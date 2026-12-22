package io.getstream.agents.reactnative;

import androidx.annotation.Nullable;
import com.facebook.react.TurboReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import com.facebook.react.uimanager.ViewManager;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class StreamAgentsPackage extends TurboReactPackage {
  private static final String DICTATION_MODULE = "StreamAgentsDictation";
  private static final String AGENT_MODULE = "StreamAgentsAgent";
  private static final String PHOTOS_MODULE = "StreamAgentsPhotos";
  private static final String AUDIO_MODULE = "StreamAgentsAudio";
  private static final String CAMERA_MODULE = "StreamAgentsCamera";

  @Nullable
  @Override
  public NativeModule getModule(String name, ReactApplicationContext reactContext) {
    if (name.equals(DICTATION_MODULE)) {
      return createNewArchModule("io.getstream.agents.reactnative.StreamAgentsDictationModule", reactContext);
    }

    if (name.equals(AGENT_MODULE)) {
      return createNewArchModule("io.getstream.agents.reactnative.StreamAgentsAgentModule", reactContext);
    }

    if (name.equals(PHOTOS_MODULE)) {
      return createNewArchModule("io.getstream.agents.reactnative.StreamAgentsPhotosModule", reactContext);
    }

    if (name.equals(AUDIO_MODULE)) {
      return createNewArchModule("io.getstream.agents.reactnative.StreamAgentsAudioModule", reactContext);
    }

    if (name.equals(CAMERA_MODULE)) {
      return createNewArchModule("io.getstream.agents.reactnative.StreamAgentsCameraModule", reactContext);
    }

    return null;
  }

  @Override
  public ReactModuleInfoProvider getReactModuleInfoProvider() {
    return () -> {
      final Map<String, ReactModuleInfo> moduleInfos = new HashMap<>();
      moduleInfos.put(
              DICTATION_MODULE,
              new ReactModuleInfo(
                      DICTATION_MODULE,
                      DICTATION_MODULE,
                      false, // canOverrideExistingModule
                      false, // needsEagerInit
                      false, // hasConstants
                      false, // isCxxModule
                      true // isTurboModule
              ));
      moduleInfos.put(
              AGENT_MODULE,
              new ReactModuleInfo(
                      AGENT_MODULE,
                      AGENT_MODULE,
                      false, // canOverrideExistingModule
                      false, // needsEagerInit
                      false, // hasConstants
                      false, // isCxxModule
                      true // isTurboModule
              ));
      moduleInfos.put(
              PHOTOS_MODULE,
              new ReactModuleInfo(
                      PHOTOS_MODULE,
                      PHOTOS_MODULE,
                      false, // canOverrideExistingModule
                      false, // needsEagerInit
                      false, // hasConstants
                      false, // isCxxModule
                      true // isTurboModule
              ));
      moduleInfos.put(
              AUDIO_MODULE,
              new ReactModuleInfo(
                      AUDIO_MODULE,
                      AUDIO_MODULE,
                      false, // canOverrideExistingModule
                      false, // needsEagerInit
                      false, // hasConstants
                      false, // isCxxModule
                      true // isTurboModule
              ));
      moduleInfos.put(
              CAMERA_MODULE,
              new ReactModuleInfo(
                      CAMERA_MODULE,
                      CAMERA_MODULE,
                      false, // canOverrideExistingModule
                      false, // needsEagerInit
                      false, // hasConstants
                      false, // isCxxModule
                      true // isTurboModule
              ));
      return moduleInfos;
    };
  }

  @Override
  public List<ViewManager> createViewManagers(ReactApplicationContext reactContext) {
    return Arrays.<ViewManager>asList(
            new StreamAgentsShimmerViewManager(),
            new StreamAgentsPerfTextViewManager(),
            new StreamAgentsCameraPreviewManager());
  }

  @Nullable
  private NativeModule createNewArchModule(
          String className,
          ReactApplicationContext reactContext
  ) {
    try {
      Class<?> moduleClass = Class.forName(className);
      return (NativeModule) moduleClass
              .getConstructor(ReactApplicationContext.class)
              .newInstance(reactContext);
    } catch (Throwable ignored) {
      return null;
    }
  }
}
