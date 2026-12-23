import { LoginSchema, RegisterSchema } from '@vehicle-vault/shared';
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

type Errors = { name?: string; email?: string; password?: string };

export function SignInScreen() {
  const { signIn, endedMessage } = useAccountState();
  const [isNew, setIsNew] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState<'password' | 'google' | null>(null);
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
      <Button
        kind="secondary"
        onPress={() => {
          setIsNew(!isNew);
          setErrors({});
          setFailure(null);
        }}
      >
        {isNew ? 'I already have an account' : 'Create an account'}
      </Button>
      {isNew ? null : (
        <Text variant="small" tone="fg3">
          Forgot your password? Reset it on the Vehicle Vault website.
        </Text>
      )}
    </Screen>
  );
}
