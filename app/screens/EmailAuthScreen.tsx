import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { BorderRadius, FontSize, Spacing } from '../constants/theme';
import type { AuthStackParamList } from '../navigation/types';

interface EmailAuthScreenProps {
  initialMode?: 'signin' | 'signup';
  initialEmail?: string;
  onSignInEmail: (email: string, password: string) => void;
  onSignUpEmail: (email: string, password: string) => void;
  loading: boolean;
}

export function EmailAuthScreen({
  initialMode = 'signin',
  initialEmail,
  onSignInEmail,
  onSignUpEmail,
  loading,
}: EmailAuthScreenProps) {
  const navigation = useNavigation<StackNavigationProp<AuthStackParamList, 'EmailAuth'>>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const passwordInputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);

  const [isSignUp, setIsSignUp] = useState(initialMode === 'signup');

  useEffect(() => {
    setIsSignUp(initialMode === 'signup');
  }, [initialMode]);

  const [email, setEmail] = useState(initialEmail ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<'email' | 'password' | null>(null);

  useEffect(() => {
    if (initialEmail) {
      setEmail(initialEmail);
    }
  }, [initialEmail]);

  const canSubmit = email.trim().length > 0 && password.trim().length > 0 && !loading;

  const handleSubmit = () => {
    if (!canSubmit) return;
    isSignUp ? onSignUpEmail(email.trim(), password) : onSignInEmail(email.trim(), password);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: insets.top + Spacing.md,
            paddingBottom: Math.max(insets.bottom, Spacing.lg) + Spacing.lg,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Top bar */}
        <View style={styles.topRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => navigation.goBack()}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={22} color="#F3F4F6" />
          </TouchableOpacity>

          <View style={styles.segment}>
            {(['Sign in', 'Sign up'] as const).map((label, idx) => {
              const active = idx === 1 ? isSignUp : !isSignUp;
              return (
                <TouchableOpacity
                  key={label}
                  style={[styles.segmentItem, active && styles.segmentItemActive]}
                  onPress={() => setIsSignUp(idx === 1)}
                  activeOpacity={0.85}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.backPlaceholder} />
        </View>

        {/* Form */}
        <View style={styles.formWrap}>
          <Text style={styles.heading}>{isSignUp ? 'Sign up' : 'Sign in'}</Text>

          <View
            style={[
              styles.inputShell,
              focusedField === 'email' && { borderColor: colors.primary },
            ]}
          >
            <Ionicons
              name="mail-outline"
              size={19}
              color={focusedField === 'email' ? colors.primary : '#6E7385'}
              style={styles.inputIcon}
            />
            <TextInput
              style={styles.inputField}
              value={email}
              onChangeText={setEmail}
              onFocus={() => setFocusedField('email')}
              onBlur={() => setFocusedField((prev) => (prev === 'email' ? null : prev))}
              placeholder="Email"
              placeholderTextColor="#6E7385"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="next"
              onSubmitEditing={() => passwordInputRef.current?.focus()}
            />
          </View>

          <View
            style={[
              styles.inputShell,
              focusedField === 'password' && { borderColor: colors.primary },
            ]}
          >
            <Ionicons
              name="lock-closed-outline"
              size={19}
              color={focusedField === 'password' ? colors.primary : '#6E7385'}
              style={styles.inputIcon}
            />
            <TextInput
              ref={passwordInputRef}
              style={styles.inputField}
              value={password}
              onChangeText={setPassword}
              onFocus={() => setFocusedField('password')}
              onBlur={() => setFocusedField((prev) => (prev === 'password' ? null : prev))}
              placeholder="Password"
              placeholderTextColor="#6E7385"
              secureTextEntry={!showPassword}
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />
            <TouchableOpacity
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            >
              <Ionicons
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color="#6E7385"
              />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.submitBtn,
              { backgroundColor: colors.primary },
              !canSubmit && styles.submitBtnDisabled,
            ]}
            onPress={handleSubmit}
            disabled={!canSubmit}
            activeOpacity={0.9}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.submitText}>
                {isSignUp ? 'Create account' : 'Continue'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Minimal footer */}
        <View style={styles.legalRow}>
          <TouchableOpacity
            onPress={() => navigation.navigate('LegalDocument', { document: 'terms' })}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.legalLink}>Terms</Text>
          </TouchableOpacity>
          <Text style={styles.legalDot}>·</Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('LegalDocument', { document: 'privacy' })}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.legalLink}>Privacy</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#09090D',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: '#12121A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backPlaceholder: {
    width: 40,
    height: 40,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#12121A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: BorderRadius.full,
    padding: 3,
  },
  segmentItem: {
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
  },
  segmentItemActive: {
    backgroundColor: '#20202C',
  },
  segmentText: {
    color: '#767B8E',
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  segmentTextActive: {
    color: '#F9FAFB',
    fontWeight: '700',
  },
  formWrap: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
  },
  heading: {
    color: '#F9FAFB',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.7,
    marginBottom: Spacing.xl,
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111118',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 14,
    paddingHorizontal: Spacing.md + 2,
    height: 54,
    marginBottom: Spacing.md,
  },
  inputIcon: {
    marginRight: Spacing.sm + 2,
  },
  inputField: {
    flex: 1,
    color: '#F9FAFB',
    fontSize: FontSize.md,
    paddingVertical: Spacing.sm,
  },
  submitBtn: {
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  submitBtnDisabled: {
    opacity: 0.45,
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: FontSize.md + 1,
    fontWeight: '700',
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  legalLink: {
    color: '#6E7385',
    fontSize: FontSize.xs + 1,
    fontWeight: '500',
  },
  legalDot: {
    color: '#6E7385',
    fontSize: FontSize.xs + 1,
  },
});
