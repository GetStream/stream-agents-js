import AVFoundation
import UIKit

/// The capture session of the camera the agent looks through on a voice call, shared with the
/// previews that draw it. `StreamAgentsCameraModule` sets it while the camera is on; it is compiled
/// only into apps that opt into the camera. The previews, which read it, are always compiled:
/// codegen names every component of the package, and a missing one would fail at launch. Nothing
/// here reaches the camera itself. Main thread only.
@objc(StreamAgentsCameraHub)
public final class StreamAgentsCameraHub: NSObject {
  @objc public static let shared = StreamAgentsCameraHub()

  /// Posted on the main thread each time `session` or `device` changes.
  static let changed = Notification.Name("StreamAgentsCameraHubChanged")

  /// The session while the camera is on, or nil.
  private(set) var session: AVCaptureSession?
  /// The camera the session runs, which a preview turns its picture upright by.
  private(set) var device: AVCaptureDevice?

  /// Shows `session`, running `device`, in every preview; nil for neither.
  func show(_ session: AVCaptureSession?, device: AVCaptureDevice?) {
    self.session = session
    self.device = device
    NotificationCenter.default.post(name: Self.changed, object: self)
  }
}

/// What the camera the agent looks through shows: the view of `VoiceCameraPreview`, drawn by the
/// same capture session the agent's frames come from. It draws nothing while the camera is off,
/// fills its bounds cropping the picture's edges, and shows a front lens mirrored.
@objc(StreamAgentsCameraPreviewView)
public final class StreamAgentsCameraPreviewView: UIView {
  public override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

  private var previewLayer: AVCaptureVideoPreviewLayer {
    // swiftlint:disable:next force_cast
    layer as! AVCaptureVideoPreviewLayer
  }

  /// Turns the picture upright on iOS 17 and later, as the device turns.
  private var rotation: NSObject?
  private var rotationObservation: NSKeyValueObservation?

  public override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    backgroundColor = .black
    previewLayer.videoGravity = .resizeAspectFill
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(hubChanged),
      name: StreamAgentsCameraHub.changed,
      object: nil
    )
    if #unavailable(iOS 17.0) {
      // The rotation coordinator says so from iOS 17. Before, a turn of the interface that leaves
      // this view's frame as it was lays nothing out again.
      NotificationCenter.default.addObserver(
        self,
        selector: #selector(interfaceTurned),
        name: UIApplication.didChangeStatusBarOrientationNotification,
        object: nil
      )
    }
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
    rotationObservation?.invalidate()
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    show()
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    turnUpright()
  }

  @objc private func hubChanged() {
    show()
  }

  @objc private func interfaceTurned() {
    turnUpright()
  }

  /// Draws the hub's session while this is on screen, and nothing otherwise.
  private func show() {
    let hub = StreamAgentsCameraHub.shared
    let session = window == nil ? nil : hub.session
    if previewLayer.session !== session {
      previewLayer.session = session
    }
    follow(session == nil ? nil : hub.device)
    turnUpright()
  }

  /// Follows how `device` must turn to stand upright, on iOS 17 and later.
  private func follow(_ device: AVCaptureDevice?) {
    guard #available(iOS 17.0, *) else { return }
    let current = (rotation as? AVCaptureDevice.RotationCoordinator)?.device
    if current === device { return }
    rotationObservation?.invalidate()
    rotationObservation = nil
    rotation = nil
    guard let device else { return }
    let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
    rotation = coordinator
    rotationObservation = coordinator.observe(
      \.videoRotationAngleForHorizonLevelPreview, options: [.new]
    ) { [weak self] _, _ in
      DispatchQueue.main.async { self?.turnUpright() }
    }
  }

  private func turnUpright() {
    guard let connection = previewLayer.connection else { return }
    if #available(iOS 17.0, *) {
      guard let coordinator = rotation as? AVCaptureDevice.RotationCoordinator else { return }
      let angle = coordinator.videoRotationAngleForHorizonLevelPreview
      if connection.isVideoRotationAngleSupported(angle) {
        connection.videoRotationAngle = angle
      }
    } else if connection.isVideoOrientationSupported {
      // The interface's orientation, named as the capture connection names it.
      switch window?.windowScene?.interfaceOrientation ?? .portrait {
      case .landscapeLeft: connection.videoOrientation = .landscapeLeft
      case .landscapeRight: connection.videoOrientation = .landscapeRight
      case .portraitUpsideDown: connection.videoOrientation = .portraitUpsideDown
      default: connection.videoOrientation = .portrait
      }
    }
  }
}
