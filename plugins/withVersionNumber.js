/**
 * onnxruntime-react-native 1.24 compares versions with Gradle's old
 * VersionNumber class, which Gradle 9 removed, so Android builds stop with
 * "Could not get unknown property 'VersionNumber'". Subprojects can read the
 * root project's extra properties: give them a stand-in there. Remove this
 * once the package no longer needs it.
 */
const { withProjectBuildGradle } = require('expo/config-plugins');

const TAG = '// shelf: VersionNumber for onnxruntime-react-native';

module.exports = (config) =>
  withProjectBuildGradle(config, (gradle) => {
    if (!gradle.modResults.contents.includes(TAG)) {
      gradle.modResults.contents += `\n${TAG}\next.VersionNumber = [parse: { version -> org.gradle.util.GradleVersion.version(version.toString()) }]\n`;
    }
    return gradle;
  });
