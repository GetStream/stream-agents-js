#import "StreamAgentsAudio.h"

#ifdef RCT_NEW_ARCH_ENABLED

#import <React/RCTInitializing.h>
#import <atomic>

// Implemented in StreamAgentsAudioModule.swift. Declared here rather than through the generated
// Swift header, as the other modules do, so this file needs neither that header nor WebRTC's.
@interface StreamAgentsAudioModule : NSObject
@property (nonatomic, copy, nullable) void (^emitEvent)(NSString *name, NSDictionary<NSString *, id> *body);
@property (nonatomic, copy, nullable) id _Nullable (^webRTCModuleProvider)(void);
- (void)initialize;
- (void)invalidate;
- (void)startWithRoute:(nullable NSString *)route
               resolve:(void (^)(void))resolve
                reject:(void (^)(NSString *code, NSString *message, NSError *_Nullable error))reject;
- (void)stopWithResolve:(void (^)(void))resolve;
- (BOOL)isActive;
- (void)setSpeakerOn:(BOOL)on;
- (NSString *)currentRoute;
- (NSDictionary<NSString *, id> *)deviceDetails;
- (NSDictionary<NSString *, id> *)deviceState;
- (void)startObservingDeviceState;
- (void)stopObservingDeviceState;
@end

@interface StreamAgentsAudio () <RCTInitializing>
@end

@implementation StreamAgentsAudio {
  StreamAgentsAudioModule *_impl;
  std::atomic<bool> _hasListeners;
}

// Registered here rather than through `codegenConfig.ios.modulesProvider`: the provider list is
// resolved at startup and reports a missing class as an error, while this module is only compiled
// into apps that have a WebRTC package.
RCT_EXPORT_MODULE(StreamAgentsAudio)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    _hasListeners = false;
    _impl = [StreamAgentsAudioModule new];
    __weak StreamAgentsAudio *weakSelf = self;
    _impl.emitEvent = ^(NSString *name, NSDictionary<NSString *, id> *body) {
      StreamAgentsAudio *strongSelf = weakSelf;
      // Events while JS listens to nothing are dropped, rather than logged as warnings.
      if (strongSelf && strongSelf->_hasListeners) {
        [strongSelf sendEventWithName:name body:body];
      }
    };
    // The module registry is set after init.
    _impl.webRTCModuleProvider = ^id {
      return [weakSelf.moduleRegistry moduleForName:"WebRTCModule"];
    };
  }
  return self;
}

// Only on the instance React Native wires to JS: the generated module providers may also create
// throwaway instances that are never initialized nor invalidated.
- (void)initialize
{
  [_impl initialize];
}

- (void)invalidate
{
  [_impl invalidate];
  [super invalidate];
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ @"audioRouteChange", @"audioInterruption", @"thermalStateChange", @"powerModeChange" ];
}

- (void)startObserving
{
  _hasListeners = true;
  [_impl startObservingDeviceState];
}

- (void)stopObserving
{
  _hasListeners = false;
  [_impl stopObservingDeviceState];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStreamAgentsAudioSpecJSI>(params);
}

- (void)start:(JS::NativeStreamAgentsAudio::AudioStartOptions &)options
      resolve:(RCTPromiseResolveBlock)resolve
       reject:(RCTPromiseRejectBlock)reject
{
  NSString *route = options.route();
  [_impl startWithRoute:route
      resolve:^{
        resolve(nil);
      }
      reject:^(NSString *code, NSString *message, NSError *error) {
        reject(code, message, error);
      }];
}

- (void)stop:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  [_impl stopWithResolve:^{
    resolve(nil);
  }];
}

- (NSNumber *)isActive
{
  return @([_impl isActive]);
}

- (void)setSpeakerOn:(BOOL)on
{
  [_impl setSpeakerOn:on];
}

- (NSString *)currentRoute
{
  return [_impl currentRoute];
}

- (NSDictionary *)deviceDetails
{
  return [_impl deviceDetails];
}

- (NSDictionary *)deviceState
{
  return [_impl deviceState];
}

@end

#endif
