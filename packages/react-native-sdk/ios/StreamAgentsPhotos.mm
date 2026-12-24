#import "StreamAgentsPhotos.h"

#ifdef RCT_NEW_ARCH_ENABLED

#import <ImageIO/ImageIO.h>

static CGImageRef StreamAgentsOpaqueImage(CGImageRef image)
{
  CGImageAlphaInfo alpha = CGImageGetAlphaInfo(image);
  if (alpha == kCGImageAlphaNone || alpha == kCGImageAlphaNoneSkipFirst ||
      alpha == kCGImageAlphaNoneSkipLast) {
    return CGImageRetain(image);
  }
  size_t width = CGImageGetWidth(image);
  size_t height = CGImageGetHeight(image);
  CGColorSpaceRef space = CGColorSpaceCreateDeviceRGB();
  CGContextRef context =
      CGBitmapContextCreate(NULL, width, height, 8, 0, space, (CGBitmapInfo)kCGImageAlphaNoneSkipLast);
  CGColorSpaceRelease(space);
  if (!context) {
    return CGImageRetain(image);
  }
  CGRect bounds = CGRectMake(0, 0, width, height);
  CGContextSetRGBFillColor(context, 1, 1, 1, 1);
  CGContextFillRect(context, bounds);
  CGContextDrawImage(context, bounds, image);
  CGImageRef opaque = CGBitmapContextCreateImage(context);
  CGContextRelease(context);
  return opaque ?: CGImageRetain(image);
}

static NSData *_Nullable StreamAgentsShrunkPhoto(NSURL *url, double longestSide, double quality)
{
  CGImageSourceRef source = CGImageSourceCreateWithURL(
      (__bridge CFURLRef)url, (__bridge CFDictionaryRef) @{(id)kCGImageSourceShouldCache : @NO});
  if (!source) {
    return nil;
  }
  NSDictionary *properties =
      (__bridge_transfer NSDictionary *)CGImageSourceCopyPropertiesAtIndex(source, 0, NULL);
  double longest = MAX([properties[(id)kCGImagePropertyPixelWidth] doubleValue],
                       [properties[(id)kCGImagePropertyPixelHeight] doubleValue]);
  if (longest <= 0) {
    CFRelease(source);
    return nil;
  }
  NSDictionary *options = @{
    (id)kCGImageSourceCreateThumbnailFromImageAlways : @YES,
    (id)kCGImageSourceCreateThumbnailWithTransform : @YES,
    (id)kCGImageSourceShouldCacheImmediately : @YES,
    (id)kCGImageSourceThumbnailMaxPixelSize : @(MIN(longestSide, longest)),
  };
  CGImageRef thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)options);
  CFRelease(source);
  if (!thumbnail) {
    return nil;
  }
  CGImageRef image = StreamAgentsOpaqueImage(thumbnail);
  CGImageRelease(thumbnail);

  NSMutableData *data = [NSMutableData data];
  CGImageDestinationRef destination =
      CGImageDestinationCreateWithData((__bridge CFMutableDataRef)data, CFSTR("public.jpeg"), 1, NULL);
  if (!destination) {
    CGImageRelease(image);
    return nil;
  }
  CGImageDestinationAddImage(
      destination,
      image,
      (__bridge CFDictionaryRef) @{(id)kCGImageDestinationLossyCompressionQuality : @(quality)});
  BOOL written = CGImageDestinationFinalize(destination);
  CFRelease(destination);
  CGImageRelease(image);
  return written ? data : nil;
}

@implementation StreamAgentsPhotos {
  dispatch_queue_t _queue;
}

RCT_EXPORT_MODULE(StreamAgentsPhotos)

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    _queue = dispatch_queue_create("io.getstream.agents.photos", DISPATCH_QUEUE_SERIAL);
  }
  return self;
}

- (void)shrinkPhoto:(NSString *)uri
        longestSide:(double)longestSide
            quality:(double)quality
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  dispatch_async(_queue, ^{
    NSURL *url = [NSURL URLWithString:uri];
    NSData *jpeg = url.isFileURL ? StreamAgentsShrunkPhoto(url, longestSide, quality) : nil;
    if (jpeg) {
      resolve([jpeg base64EncodedStringWithOptions:0]);
    } else {
      reject(@"stream_agents_photo", [NSString stringWithFormat:@"the photo at %@ could not be read", uri], nil);
    }
  });
}

- (void)copyPhoto:(NSString *)uri
             name:(NSString *)name
          resolve:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject
{
  NSURL *url = [NSURL URLWithString:uri];
  void (^fail)(NSError *) = ^(NSError *error) {
    reject(@"stream_agents_photo", @"the photo could not be copied", error);
  };
  if (!url) {
    fail(nil);
    return;
  }
  [[NSURLSession.sharedSession
        dataTaskWithURL:url
      completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
        NSInteger status =
            [response isKindOfClass:NSHTTPURLResponse.class] ? ((NSHTTPURLResponse *)response).statusCode : 200;
        if (!data.length || status >= 400) {
          fail(error);
          return;
        }
        NSURL *folder = [[NSURL fileURLWithPath:NSTemporaryDirectory() isDirectory:YES]
            URLByAppendingPathComponent:NSUUID.UUID.UUIDString
                            isDirectory:YES];
        NSURL *copy = [folder URLByAppendingPathComponent:name.lastPathComponent isDirectory:NO];
        NSError *failure = nil;
        if ([NSFileManager.defaultManager createDirectoryAtURL:folder
                                   withIntermediateDirectories:YES
                                                    attributes:nil
                                                         error:&failure] &&
            [data writeToURL:copy options:NSDataWritingAtomic error:&failure]) {
          resolve(copy.absoluteString);
        } else {
          fail(failure);
        }
      }] resume];
}

- (void)sharePhoto:(NSString *)uri resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject
{
  reject(@"stream_agents_photo", @"on iOS, a photo is shared with React Native's Share", nil);
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeStreamAgentsPhotosSpecJSI>(params);
}

@end

#endif
