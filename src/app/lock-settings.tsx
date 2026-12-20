import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getInstalledApps, isNativeBlockAvailable, type InstalledApp } from '@/lib/blocker';
import {
  hashPasscode,
  isSettingsPackage,
  loadLockMode,
  saveLockMode,
  verifyPasscode,
  type LockMode,
} from '@/lib/lock';
import { useTheme } from '@/lib/theme';
import type { Palette } from '@/lib/theme';

const MAX_ROWS = 100;

export default function LockSettingsScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [mode, setMode] = useState<LockMode | null>(null);
  const [apps] = useState<InstalledApp[]>(() => getInstalledApps());
  const [unlocked, setUnlocked] = useState(false);
  const [gateCode, setGateCode] = useState('');
  const [gateError, setGateError] = useState('');
  const [filter, setFilter] = useState('');
  const [addingKept, setAddingKept] = useState(false);
  const [passcode, setPasscode] = useState('');

  useEffect(() => {
    let active = true;
    loadLockMode().then((loaded) => {
      if (!active) return;
      setMode(loaded);
      setUnlocked(!loaded.passcodeHash);
    });
    return () => {
      active = false;
    };
  }, []);

  const unlock = async () => {
    if (!mode?.passcodeHash) return;
    if (await verifyPasscode(gateCode, mode.passcodeHash)) {
      setGateCode('');
      setGateError('');
      setUnlocked(true);
      return;
    }
    setGateError('Wrong passcode');
  };

  const update = (next: LockMode) => {
    setMode(next);
    saveLockMode(next);
  };

  const toggle = (packageName: string) => {
    if (!mode) return;
    const key = mode.strict ? 'allowed' : 'blocked';
    const list = mode[key];
    const has = list.includes(packageName);
    update({
      ...mode,
      [key]: has ? list.filter((entry) => entry !== packageName) : [...list, packageName],
    });
  };

  const savePasscode = async () => {
    if (!mode || !passcode.trim()) return;
    update({ ...mode, passcodeHash: await hashPasscode(passcode.trim()) });
    setPasscode('');
  };

  if (!mode) {
    return <View style={styles.container} />;
  }

  // A passcode protects the lock itself, not just the way out of a session -
  // otherwise the lock could be quietly dismantled between sessions.
  if (!unlocked) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 48 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headerRow}>
          <Pressable onPress={() => router.back()} hitSlop={12}>
            <Text style={styles.back}>‹ Back</Text>
          </Pressable>
          <Text style={styles.heading}>Lock settings</Text>
        </View>

        <View style={styles.gateCard}>
          <Text style={styles.gateKicker}>LOCKED</Text>
          <Text style={styles.gateTitle}>Your passcode protects these settings</Text>
          <Text style={styles.gateBody}>
            Unlock with the commitment passcode to change how the lock behaves. That is what stops
            the lock from being quietly switched off in a weak moment.
          </Text>
          <View style={styles.passRow}>
            <TextInput
              style={styles.passInput}
              value={gateCode}
              onChangeText={setGateCode}
              placeholder="Passcode"
              placeholderTextColor={colors.muted}
              secureTextEntry
              autoFocus
              autoCapitalize="none"
              onSubmitEditing={unlock}
            />
            <Pressable style={styles.passButton} onPress={unlock}>
              <Text style={styles.passButtonText}>Unlock</Text>
            </Pressable>
          </View>
          {gateError ? <Text style={styles.gateError}>{gateError}</Text> : null}
          <Text style={styles.gateHint}>
            Forgotten it? Reinstalling the app clears the passcode, along with your stats.
          </Text>
        </View>
      </ScrollView>
    );
  }

  const appName = (packageName: string) =>
    apps.find((app) => app.packageName === packageName)?.name ?? packageName;

  const filterText = filter.trim().toLowerCase();
  const matchesFilter = (app: InstalledApp) =>
    !filterText ||
    app.name.toLowerCase().includes(filterText) ||
    app.packageName.toLowerCase().includes(filterText);

  const keptApps = mode.allowed;
  const addableApps = apps
    .filter(
      (app) =>
        !mode.allowed.includes(app.packageName) &&
        !isSettingsPackage(app.packageName) &&
        matchesFilter(app)
    )
    .slice(0, MAX_ROWS);
  const blockableApps = apps.filter(matchesFilter).slice(0, MAX_ROWS);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 48 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.heading}>Lock settings</Text>
      </View>

      {!isNativeBlockAvailable() ? (
        <View style={styles.noticeCard}>
          <Text style={styles.noticeTitle}>App blocking needs the Android build</Text>
          <Text style={styles.noticeBody}>
            In Expo Go the lock can only pause sessions. Build the Android app
            (docs/ANDROID-SETUP.md) to enforce the block.
          </Text>
        </View>
      ) : null}

      <View style={styles.rowCard}>
        <View style={styles.rowCardText}>
          <Text style={styles.rowTitle}>Strict hardcore mode</Text>
          <Text style={styles.rowSub}>
            During a session every app is blocked except Shelf, the system and the apps you keep
            below. System Settings always stays closed, so the lock can’t be switched off from
            there.
          </Text>
        </View>
        <Switch
          value={mode.strict}
          onValueChange={(value) => update({ ...mode, strict: value })}
          trackColor={{ true: colors.accent, false: colors.cardAlt }}
          thumbColor={colors.card}
          accessibilityLabel="Strict hardcore mode"
        />
      </View>

      {mode.strict ? (
        <>
          <Text style={styles.sectionLabel}>Apps you can keep</Text>
          {keptApps.length === 0 ? (
            <Text style={styles.mutedLine}>
              Nothing kept - even your phone app will be closed during a session.
            </Text>
          ) : (
            keptApps.map((packageName) => (
              <View key={packageName} style={styles.appRow}>
                <View style={styles.appInfo}>
                  <Text style={styles.appName}>{appName(packageName)}</Text>
                  <Text style={styles.appPackage} numberOfLines={1}>
                    {packageName}
                  </Text>
                </View>
                <Pressable
                  onPress={() => toggle(packageName)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Stop keeping ${appName(packageName)} open during sessions`}
                >
                  <Text style={styles.remove}>✕</Text>
                </Pressable>
              </View>
            ))
          )}
          <Pressable
            style={styles.addKeptButton}
            onPress={() => {
              setAddingKept((value) => !value);
              setFilter('');
            }}
          >
            <Text style={styles.addKeptText}>
              {addingKept ? 'Close' : '＋ Keep another app'}
            </Text>
          </Pressable>

          {addingKept ? (
            <>
              <TextInput
                style={styles.filterInput}
                value={filter}
                onChangeText={setFilter}
                placeholder="Search installed apps…"
                placeholderTextColor={colors.muted}
                autoCorrect={false}
              />
              {addableApps.map((app) => (
                <Pressable
                  key={app.packageName}
                  style={styles.appRow}
                  onPress={() => toggle(app.packageName)}
                  accessibilityRole="button"
                  accessibilityLabel={`Keep ${app.name} open during sessions`}
                >
                  <View style={styles.appInfo}>
                    <Text style={styles.appName}>{app.name}</Text>
                    <Text style={styles.appPackage} numberOfLines={1}>
                      {app.packageName}
                    </Text>
                  </View>
                  <Text style={styles.addPlus}>＋</Text>
                </Pressable>
              ))}
            </>
          ) : null}
        </>
      ) : (
        <>
          <Text style={styles.sectionLabel}>Apps to block</Text>
          <TextInput
            style={styles.filterInput}
            value={filter}
            onChangeText={setFilter}
            placeholder="Search installed apps…"
            placeholderTextColor={colors.muted}
            autoCorrect={false}
          />
          {blockableApps.map((app) => {
            const checked = mode.blocked.includes(app.packageName);
            return (
              <Pressable
                key={app.packageName}
                style={styles.appRow}
                onPress={() => toggle(app.packageName)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                accessibilityLabel={`Block ${app.name} during sessions`}
              >
                <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                  {checked ? <Text style={styles.checkmark}>✓</Text> : null}
                </View>
                <View style={styles.appInfo}>
                  <Text style={styles.appName}>{app.name}</Text>
                  <Text style={styles.appPackage} numberOfLines={1}>
                    {app.packageName}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </>
      )}

      <Text style={styles.sectionLabel}>Commitment passcode</Text>
      <View style={styles.passCard}>
        <Text style={styles.passStatus}>
          {mode.passcodeHash
            ? 'Passcode set - required to end a session early and to change these settings.'
            : 'No passcode - ending a session early needs a 30s wait instead, and these settings stay open.'}
        </Text>
        <View style={styles.passRow}>
          <TextInput
            style={styles.passInput}
            value={passcode}
            onChangeText={setPasscode}
            placeholder={mode.passcodeHash ? 'New passcode' : 'Set a passcode'}
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoCapitalize="none"
          />
          <Pressable style={styles.passButton} onPress={savePasscode}>
            <Text style={styles.passButtonText}>Save</Text>
          </Pressable>
        </View>
        {mode.passcodeHash ? (
          <Pressable onPress={() => update({ ...mode, passcodeHash: null })}>
            <Text style={styles.removePass}>Remove passcode</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { paddingHorizontal: 20 },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
    back: { color: colors.muted, fontSize: 15, fontWeight: '600' },
    heading: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
    noticeCard: { backgroundColor: colors.accentSoft, borderRadius: 14, padding: 14, marginBottom: 14 },
    noticeTitle: { color: colors.accent, fontWeight: '700', fontSize: 13, marginBottom: 4 },
    noticeBody: { color: colors.text, fontSize: 12, lineHeight: 17 },
    rowCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 16,
      marginBottom: 8,
    },
    rowCardText: { flex: 1 },
    rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 2 },
    rowSub: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    sectionLabel: {
      color: colors.muted,
      fontSize: 12,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 10,
      marginTop: 16,
    },
    mutedLine: { color: colors.muted, fontSize: 12, marginBottom: 8 },
    filterInput: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
      marginBottom: 10,
    },
    appRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
      marginBottom: 6,
    },
    appInfo: { flex: 1, minWidth: 0 },
    appName: { color: colors.text, fontSize: 14, fontWeight: '600' },
    appPackage: { color: colors.muted, fontSize: 11, marginTop: 1 },
    remove: { color: colors.muted, fontSize: 14 },
    addPlus: { color: colors.accent, fontSize: 16, fontWeight: '700' },
    addKeptButton: {
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginBottom: 8,
    },
    addKeptText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    checkmark: { color: colors.bg, fontWeight: '800', fontSize: 12 },
    passCard: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 16,
    },
    passStatus: { color: colors.muted, fontSize: 12, lineHeight: 17, marginBottom: 10 },
    passRow: { flexDirection: 'row', gap: 8 },
    passInput: {
      flex: 1,
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
    },
    passButton: {
      backgroundColor: colors.accent,
      borderRadius: 10,
      paddingHorizontal: 16,
      justifyContent: 'center',
    },
    passButtonText: { color: colors.bg, fontWeight: '700', fontSize: 13 },
    gateCard: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 18,
      padding: 20,
    },
    gateKicker: {
      color: colors.accent,
      fontSize: 11,
      letterSpacing: 2,
      fontWeight: '700',
      marginBottom: 10,
    },
    gateTitle: { color: colors.text, fontSize: 19, fontWeight: '700', marginBottom: 8 },
    gateBody: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 16 },
    gateError: { color: colors.danger, fontSize: 12, marginTop: 8 },
    gateHint: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 14 },
    removePass: { color: colors.danger, fontSize: 12, marginTop: 10, fontWeight: '600' },
  });
