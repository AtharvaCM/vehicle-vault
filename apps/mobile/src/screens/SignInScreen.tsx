import { LoginSchema, PasswordResetRequestSchema, RegisterSchema } from '@vehicle-vault/shared';
import { useRef, useState } from 'react';
import { type TextInput, View } from 'react-native';

import { Button } from '../components/Button';
import { Field } from '../components/Field';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { ApiError, messageOf, OfflineError } from '../lib/api/errors';
import { authApi } from '../lib/auth/authApi';
import { isGoogleAvailable, pickGoogleAccount } from '../lib/auth/google';
import type { Session } from '../lib/auth/session';
import { reportError } from '../lib/sentry';
import { useAccountState } from '../state/account';

type Mode = 'sign-in' | 'new' | 'reset';
type Errors = { name?: string; email?: string; password?: string };

export function SignInScreen() {
  const { signIn, endedMessage } = useAccountState();
  const [mode, setMode] = useState<Mode>('sign-in');
  const isNew = mode === 'new';
  /** The address a reset link was asked for. */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<'password' | 'google' | 'reset' | null>(null);
  const passwordInput = useRef<TextInput>(null);

  const run = async (kind: 'password' | 'google', start: () => Promise<Session | null>) => {
    if (busy) return;
    setBusy(kind);
    setFailure(null);
    try {
      const session = await start();
      // Signing in replaces this screen, so there is nothing left here to reset.
      if (session) return await signIn(session);
    } catch (error) {
      if (!(error instanceof ApiError || error instanceof OfflineError)) reportError(kind, error);
      setFailure(messageOf(error));
    }
    setBusy(null);
  };

  const change = (to: Mode) => {
    setMode(to);
    setErrors({});
    setFailure(null);
    setSentTo(null);
  };

  const requestReset = async () => {
    const input = PasswordResetRequestSchema.safeParse({ email });
    if (!input.success) return setErrors({ email: 'Enter a valid email address' });
    if (busy) return;
    setErrors({});
    setBusy('reset');
    setFailure(null);
    setSentTo(null);
    try {
      await authApi.requestPasswordReset(input.data.email);
      setSentTo(input.data.email);
    } catch (error) {
      if (!(error instanceof ApiError || error instanceof OfflineError))
        reportError('reset', error);
      setFailure(messageOf(error));
    }
    setBusy(null);
  };

  const submit = () => {
    const isEmailValid = LoginSchema.shape.email.safeParse(email).success;
    const isPasswordValid = LoginSchema.shape.password.safeParse(password).success;
    const found: Errors = {
      name:
        isNew && !RegisterSchema.shape.name.safeParse(name).success ? 'Enter your name' : undefined,
      email: isEmailValid ? undefined : 'Enter a valid email address',
      password: isPasswordValid ? undefined : 'Use 8 to 72 characters',
    };
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const credentials = { email: email.trim(), password };
    void run('password', () =>
      isNew ? authApi.register({ ...credentials, name: name.trim() }) : authApi.login(credentials),
    );
  };

  if (mode === 'reset') {
    return (
      <Screen padTop>
        <Text variant="title" accessibilityRole="header">
          Reset your password
        </Text>
        {failure ? <Notice tone="late">{failure}</Notice> : null}
        {sentTo ? (
          <Notice tone="info">
            {`If ${sentTo} has an account, a link is on its way. Choose a new password there, then sign in here.`}
          </Notice>
        ) : (
          <Text tone="fg2">We email you a link to choose a new one.</Text>
        )}
        <Field
          label="Email"
          testID="reset-email"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          keyboardType="email-address"
          returnKeyType="go"
          onSubmitEditing={() => void requestReset()}
        />
        <Button busy={busy === 'reset'} onPress={() => void requestReset()}>
          {sentTo ? 'Email it again' : 'Email me a link'}
        </Button>
        <Button kind="secondary" onPress={() => change('sign-in')}>
          Back to sign in
        </Button>
      </Screen>
    );
  }

  return (
    <Screen padTop>
      <View style={{ gap: 4 }}>
        <Text variant="title" accessibilityRole="header">
          Vehicle Vault
        </Text>
        <Text tone="fg2">Log fuel at the pump, with or without signal.</Text>
      </View>

      {failure ? (
        <Notice tone="late">{failure}</Notice>
      ) : endedMessage ? (
        <Notice tone="soon">{endedMessage}</Notice>
      ) : null}

      {isGoogleAvailable ? (
        <Button
          kind="secondary"
          busy={busy === 'google'}
          onPress={() =>
            void run('google', async () => {
              const idToken = await pickGoogleAccount();
              return idToken ? authApi.google(idToken) : null;
            })
          }
        >
          Continue with Google
        </Button>
      ) : null}

      {isNew ? (
        <Field
          label="Name"
          value={name}
          onChangeText={setName}
          error={errors.name}
          autoComplete="name"
        />
      ) : null}
      <Field
        label="Email"
        testID="email"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        returnKeyType="next"
        onSubmitEditing={() => passwordInput.current?.focus()}
      />
      <Field
        ref={passwordInput}
        label="Password"
        testID="password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        hint={isNew ? 'At least 8 characters' : undefined}
        autoCapitalize="none"
        autoComplete={isNew ? 'new-password' : 'current-password'}
        secureTextEntry
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <Button onPress={submit} busy={busy === 'password'}>
        {isNew ? 'Create account' : 'Sign in'}
      </Button>
      <Button kind="secondary" onPress={() => change(isNew ? 'sign-in' : 'new')}>
        {isNew ? 'I already have an account' : 'Create an account'}
      </Button>
      {isNew ? null : (
        <Button kind="secondary" onPress={() => change('reset')}>
          Forgot your password?
        </Button>
      )}
    </Screen>
  );
}
