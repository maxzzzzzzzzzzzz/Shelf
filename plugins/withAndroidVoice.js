/**
 * Makes onnxruntime-react-native (1.24), which runs the read-aloud voice, work
 * on Android. Remove each part once the package no longer needs it.
 *
 * 1. It compares versions with Gradle's old VersionNumber class, which Gradle 9
 *    removed. Subprojects can read the root project's extra properties, so a
 *    stand-in there is enough.
 * 2. It still ships a `unimodule.json`, so Expo's autolinking takes it for an
 *    Expo module and never registers its React Native package. Without this,
 *    NativeModules.Onnxruntime is missing and Listen is unavailable.
 *
 * It also leaves out 32-bit x86: no phone needs it, and it adds some 60 MB.
 */
const {
  withGradleProperties,
  withMainApplication,
  withProjectBuildGradle,
} = require('expo/config-plugins');

const TAG = '// shelf: VersionNumber for onnxruntime-react-native';
const PACKAGE = 'add(ai.onnxruntime.reactnative.OnnxruntimePackage())';
const ANCHOR = 'PackageList(this).packages.apply {';

const withVersionNumber = (config) =>
  withProjectBuildGradle(config, (gradle) => {
    if (!gradle.modResults.contents.includes(TAG)) {
      gradle.modResults.contents += `\n${TAG}\next.VersionNumber = [parse: { version -> org.gradle.util.GradleVersion.version(version.toString()) }]\n`;
    }
    return gradle;
  });

const withPackage = (config) =>
  withMainApplication(config, (main) => {
    const { contents } = main.modResults;
    if (contents.includes(PACKAGE)) return main;
    if (!contents.includes(ANCHOR)) {
      throw new Error('withAndroidVoice: MainApplication has changed, cannot register the voice.');
    }
    main.modResults.contents = contents.replace(ANCHOR, `${ANCHOR}\n          ${PACKAGE}`);
    return main;
  });

const withArchitectures = (config) =>
  withGradleProperties(config, (gradle) => {
    const key = 'reactNativeArchitectures';
    gradle.modResults = gradle.modResults.filter((item) => item.key !== key);
    gradle.modResults.push({ type: 'property', key, value: 'armeabi-v7a,arm64-v8a,x86_64' });
    return gradle;
  });

module.exports = (config) => withArchitectures(withPackage(withVersionNumber(config)));
