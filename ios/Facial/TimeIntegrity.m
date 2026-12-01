#import <React/RCTBridgeModule.h>

// Exposes the Swift `TimeIntegrity` class (see TimeIntegrity.swift) to the React
// Native bridge so JS can call getClockAnchor / getTimeSettings.
@interface RCT_EXTERN_MODULE(TimeIntegrity, NSObject)

RCT_EXTERN_METHOD(getClockAnchor:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

RCT_EXTERN_METHOD(getTimeSettings:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)

@end
