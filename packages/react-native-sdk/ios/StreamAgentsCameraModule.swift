import AVFoundation
import CoreImage
import Foundation
import ImageIO
import UIKit

/// This device's camera for the agent to look through on a voice call (`NativeStreamAgentsCamera.ts`),
/// never sent on the call: an `AVCaptureSession` with a video data output, outside WebRTC.
/// `StreamAgentsCamera.mm` is its TurboModule.
///
/// `start` runs the back wide-angle camera, or the front one on a device with no back camera, and
/// resolves once it runs. While it runs, a frame is sampled every `every` milliseconds: upright,
/// scaled to at most `longestSide` pixels on its longest side, encoded as a JPEG of `quality`, and
/// the newest `keep` are kept here. Each one kept is told to JS as `cameraFrame`, and `jpeg` hands
/// one over as the agent asks. It goes off by itself when the app goes to the background or the
/// session fails, telling JS with `cameraEnded`. Stream Agents Android's `Camera2Vision`, on
/// AVFoundation.
///
/// Compiled only into apps that opt into the camera (see the podspec): the App Store asks every app
/// whose binary reaches the camera for its usage description.
@objc(StreamAgentsCameraModule)
public final class StreamAgentsCameraModule: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  /// Sends `cameraFrame` or `cameraEnded` to JS. Set by `StreamAgentsCamera.mm`.
  @objc public var emitEvent: ((String, [String: Any]) -> Void)?

  private struct Sampling {
    let every: TimeInterval
    let longestSide: CGFloat
    let quality: CGFloat
    let keep: Int
  }

  private struct Frame {
    let id: Int
    let jpeg: Data
  }

  /// Where the session is made, started and stopped: `startRunning` blocks until it runs.
  private let sessionQueue = DispatchQueue(label: "io.getstream.agents.camera")
  /// Where frames arrive, and are sampled and encoded.
  private let sampleQueue = DispatchQueue(label: "io.getstream.agents.camera.frames")
  private let context = CIContext(options: [.cacheIntermediates: false])

  // The session queue's.
  private var session: AVCaptureSession?
  private var output: AVCaptureVideoDataOutput?
  private var observers: [NSObjectProtocol] = []
  private var rotation: NSObject?
  private var rotationObservation: NSKeyValueObservation?
  /// Whether this asked `UIDevice` for orientation changes, which it stops asking for after.
  private var followsDevice = false

  // Under `lock`: the frames, and how they are sampled.
  private let lock = NSLock()
  private var sampling: Sampling?
  private var kept: [Frame] = []
  private var counter = 0
  /// Moved on each time the frames are forgotten, so a frame encoded across it is not kept.
  private var generation = 0
  private var lastDue: CFTimeInterval?

  @objc public func invalidate() {
    // JS went away, such as on a reload: nobody is left to turn the camera off.
    stop()
  }

  // MARK: - Permission

  /// `granted`, `denied`, or `undeclared` without `NSCameraUsageDescription`, asking the person
  /// where they have not answered yet. Asking without the description would end the app.
  @objc public func requestPermission(resolve: @escaping (String) -> Void) {
    guard Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") != nil else {
      resolve("undeclared")
      return
    }
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      resolve("granted")
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { granted in
        resolve(granted ? "granted" : "denied")
      }
    default:
      resolve("denied")
    }
  }

  // MARK: - Starting and stopping

  @objc public func start(
    every: Double,
    longestSide: Double,
    quality: Double,
    keep: Double,
    resolve: @escaping () -> Void,
    reject: @escaping (String, String) -> Void
  ) {
    let how = Sampling(
      every: max(every, 1) / 1000,
      longestSide: CGFloat(max(longestSide, 1)),
      quality: CGFloat(min(max(quality, 0.01), 1)),
      keep: max(Int(keep), 1)
    )
    sessionQueue.async { [self] in
      // On already: `startRunning` returned before this ran, so it runs.
      if session != nil {
        resolve()
        return
      }
      guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
        reject("no-permission", "the camera permission was not given")
        return
      }
      guard
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
          ?? AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
      else {
        reject("no-camera", "this device has no camera to look through")
        return
      }
      let made = AVCaptureSession()
      // The call holds the audio session: a camera with no microphone leaves it be.
      made.automaticallyConfiguresApplicationAudioSession = false
      let frames = AVCaptureVideoDataOutput()
      frames.alwaysDiscardsLateVideoFrames = true
      frames.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
      made.beginConfiguration()
      // What a phone shows the preview at, and what the agent's frames are scaled down from.
      if made.canSetSessionPreset(.hd1280x720) {
        made.sessionPreset = .hd1280x720
      }
      do {
        let input = try AVCaptureDeviceInput(device: device)
        guard made.canAddInput(input), made.canAddOutput(frames) else {
          made.commitConfiguration()
          reject("error", "the camera could not be set up")
          return
        }
        made.addInput(input)
        made.addOutput(frames)
      } catch {
        made.commitConfiguration()
        reject(code(of: error), "the camera could not be opened")
        return
      }
      made.commitConfiguration()
      frames.setSampleBufferDelegate(self, queue: sampleQueue)

      lock.lock()
      sampling = how
      forget()
      lock.unlock()

      session = made
      output = frames
      follow(device, output: frames)
      observe(made)
      made.startRunning()
      guard made.isRunning else {
        tearDown()
        reject("in-use", "the camera could not start: another app may have it")
        return
      }
      DispatchQueue.main.async {
        StreamAgentsCameraHub.shared.show(made, device: device)
      }
      resolve()
    }
  }

  /// Turns the camera off and forgets every frame kept. Safe to call when off.
  @objc public func stop() {
    sessionQueue.async { [self] in tearDown() }
  }

  /// A frame `cameraFrame` named, as base64, while it is kept.
  @objc public func jpeg(
    id: Double,
    resolve: @escaping (String) -> Void,
    reject: @escaping (String, String) -> Void
  ) {
    lock.lock()
    let frame = kept.first { $0.id == Int(id) }
    lock.unlock()
    guard let frame else {
      reject("frame-gone", "the camera no longer keeps frame \(Int(id))")
      return
    }
    resolve(frame.jpeg.base64EncodedString())
  }

  /// Lets go of the session and its frames. The session queue's.
  private func tearDown() {
    guard let running = session else { return }
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
    rotationObservation?.invalidate()
    rotationObservation = nil
    rotation = nil
    if followsDevice {
      followsDevice = false
      DispatchQueue.main.async { UIDevice.current.endGeneratingDeviceOrientationNotifications() }
    }
    output?.setSampleBufferDelegate(nil, queue: nil)
    output = nil
    session = nil
    running.stopRunning()
    lock.lock()
    sampling = nil
    forget()
    lock.unlock()
    DispatchQueue.main.async {
      if StreamAgentsCameraHub.shared.session === running {
        StreamAgentsCameraHub.shared.show(nil, device: nil)
      }
    }
  }

  /// The camera went off by itself: told to JS once, unless it was turned off first.
  private func ended(_ session: AVCaptureSession, reason: String) {
    sessionQueue.async { [self] in
      guard self.session === session else { return }
      tearDown()
      emitEvent?("cameraEnded", ["reason": reason])
    }
  }

  /// Turns the camera off as the app goes to the background, which takes it anyway, and when the
  /// session fails or is taken.
  private func observe(_ session: AVCaptureSession) {
    let center = NotificationCenter.default
    observers += [
      center.addObserver(
        forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil
      ) { [weak self] _ in
        self?.ended(session, reason: "background")
      },
      center.addObserver(forName: .AVCaptureSessionRuntimeError, object: session, queue: nil) {
        [weak self] _ in
        self?.ended(session, reason: "error")
      },
      center.addObserver(forName: .AVCaptureSessionWasInterrupted, object: session, queue: nil) {
        [weak self] note in
        let reason = (note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int)
          .flatMap(AVCaptureSession.InterruptionReason.init(rawValue:))
        switch reason {
        case .videoDeviceNotAvailableInBackground:
          self?.ended(session, reason: "background")
        case .videoDeviceInUseByAnotherClient, .videoDeviceNotAvailableWithMultipleForegroundApps:
          self?.ended(session, reason: "in-use")
        case .videoDeviceNotAvailableDueToSystemPressure:
          self?.ended(session, reason: "error")
        default:
          // Audio taken by another app: the camera has no audio, and goes on.
          break
        }
      },
    ]
  }

  /// Keeps the frames upright as the device turns: by the rotation coordinator on iOS 17 and
  /// later, and by the device's orientation before. The session queue's.
  private func follow(_ device: AVCaptureDevice, output: AVCaptureVideoDataOutput) {
    guard let connection = output.connection(with: .video) else { return }
    // Unmirrored: the agent sees the world as it is, text included, whichever lens.
    if connection.isVideoMirroringSupported {
      connection.automaticallyAdjustsVideoMirroring = false
      connection.isVideoMirrored = false
    }
    if #available(iOS 17.0, *) {
      let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: nil)
      rotation = coordinator
      let apply: (CGFloat) -> Void = { angle in
        if connection.isVideoRotationAngleSupported(angle) {
          connection.videoRotationAngle = angle
        }
      }
      apply(coordinator.videoRotationAngleForHorizonLevelCapture)
      rotationObservation = coordinator.observe(
        \.videoRotationAngleForHorizonLevelCapture, options: [.new]
      ) { [weak self] coordinator, _ in
        let angle = coordinator.videoRotationAngleForHorizonLevelCapture
        self?.sessionQueue.async { apply(angle) }
      }
    } else {
      let apply: (UIDeviceOrientation) -> Void = { orientation in
        guard connection.isVideoOrientationSupported else { return }
        switch orientation {
        case .portrait: connection.videoOrientation = .portrait
        case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
        // The device turned left has its home side on the right.
        case .landscapeLeft: connection.videoOrientation = .landscapeRight
        case .landscapeRight: connection.videoOrientation = .landscapeLeft
        default: break  // Face up or down: as it was.
        }
      }
      // Nothing waits on the session queue from the main thread, so this cannot deadlock.
      let orientation: UIDeviceOrientation = DispatchQueue.main.sync {
        UIDevice.current.beginGeneratingDeviceOrientationNotifications()
        return UIDevice.current.orientation
      }
      followsDevice = true
      apply(orientation.isValidInterfaceOrientation ? orientation : .portrait)
      observers.append(
        NotificationCenter.default.addObserver(
          forName: UIDevice.orientationDidChangeNotification, object: nil, queue: nil
        ) { [weak self] _ in
          let orientation = UIDevice.current.orientation
          self?.sessionQueue.async { apply(orientation) }
        }
      )
    }
  }

  // MARK: - Sampling

  public func captureOutput(
    _ output: AVCaptureOutput,
    didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    let now = CACurrentMediaTime()
    lock.lock()
    guard let how = sampling, lastDue.map({ now - $0 >= how.every }) ?? true else {
      lock.unlock()
      return
    }
    lastDue = now
    let since = generation
    lock.unlock()
    // Dated as the router dates its questions: Unix milliseconds by this device's clock.
    let capturedAt = Date().timeIntervalSince1970 * 1000
    guard let pixels = CMSampleBufferGetImageBuffer(sampleBuffer),
      let jpeg = encode(pixels, how: how)
    else { return }

    lock.lock()
    guard since == generation, sampling != nil else {
      lock.unlock()
      return
    }
    counter += 1
    let id = counter
    kept.append(Frame(id: id, jpeg: jpeg))
    if kept.count > how.keep {
      kept.removeFirst(kept.count - how.keep)
    }
    lock.unlock()
    emitEvent?("cameraFrame", ["id": id, "capturedAt": capturedAt])
  }

  /// The frame, already upright, scaled to fit `how.longestSide` and encoded at `how.quality`.
  private func encode(_ pixels: CVPixelBuffer, how: Sampling) -> Data? {
    var image = CIImage(cvPixelBuffer: pixels)
    let longest = max(image.extent.width, image.extent.height)
    if longest > how.longestSide {
      image = image.applyingFilter(
        "CILanczosScaleTransform",
        parameters: [kCIInputScaleKey: how.longestSide / longest, kCIInputAspectRatioKey: 1]
      )
    }
    guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
    return context.jpegRepresentation(
      of: image,
      colorSpace: space,
      options: [
        CIImageRepresentationOption(
          rawValue: kCGImageDestinationLossyCompressionQuality as String): how.quality
      ]
    )
  }

  /// Forgets every frame. Under `lock`.
  private func forget() {
    kept = []
    lastDue = nil
    generation += 1
  }

  private func code(of error: Error) -> String {
    switch (error as NSError).code {
    case AVError.Code.applicationIsNotAuthorizedToUseDevice.rawValue: return "no-permission"
    case AVError.Code.deviceNotConnected.rawValue: return "disconnected"
    case AVError.Code.deviceInUseByAnotherApplication.rawValue: return "in-use"
    default: return "error"
    }
  }
}
