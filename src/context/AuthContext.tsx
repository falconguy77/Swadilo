import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { api, getSessionToken, setSessionToken } from '../lib/api';
import type { BillingConfigStatus, UserProfile, UserRole } from '../types';

interface AuthContextValue {
  user: UserProfile | null;
  profile: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  billingConfig: BillingConfigStatus;
  authReady: boolean;
  isAdmin: boolean;
  isPartner: boolean;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName: string,
    role: Exclude<UserRole, 'admin'>
  ) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  startCheckout: (plan: 'monthly' | 'annual') => Promise<void>;
  openBillingPortal: () => Promise<void>;
}

const DEFAULT_BILLING: BillingConfigStatus = {
  configured: false,
  monthlyAvailable: false,
  annualAvailable: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [billingConfig, setBillingConfig] = useState<BillingConfigStatus>(DEFAULT_BILLING);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const isAdmin = profile?.role === 'admin';
  const isPartner = profile?.role === 'partner' || profile?.role === 'admin';

  // Fetch public Stripe billing availability once on boot
  useEffect(() => {
    void api
      .getBillingStatus()
      .then((cfg) => setBillingConfig(cfg))
      .catch(() => setBillingConfig(DEFAULT_BILLING));
  }, []);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    try {
      const res = await api.me();
      setProfile(res.user);
      setBillingConfig(res.billing);
      return res.user;
    } catch {
      return null;
    }
  }, []);

  // Listen to Firebase Auth state changes (Google Sign-In)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        // Clear any password JWT so Firebase ID token is authoritative
        setSessionToken(null);
        try {
          const res = await api.me();
          setProfile(res.user);
          setBillingConfig(res.billing);
        } catch {
          setProfile(null);
        }
      } else if (!getSessionToken()) {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSessionToken(null);
    const cred = await signInWithPopup(auth, googleProvider);
    setFirebaseUser(cred.user);
    const res = await api.me();
    setProfile(res.user);
    setBillingConfig(res.billing);
    setAuthModalOpen(false);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
    const res = await api.login({ email: email.trim(), password });
    setSessionToken(res.token);
    setProfile(res.user);
    setAuthModalOpen(false);
  }, []);

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      role: Exclude<UserRole, 'admin'>
    ) => {
      if (auth.currentUser) {
        await firebaseSignOut(auth);
      }
      const res = await api.register({
        email: email.trim(),
        password,
        displayName: displayName.trim(),
        role,
      });
      setSessionToken(res.token);
      setProfile(res.user);
      setAuthModalOpen(false);
    },
    []
  );

  const signOut = useCallback(async () => {
    setSessionToken(null);
    setProfile(null);
    if (auth.currentUser) {
      await firebaseSignOut(auth);
    }
    setFirebaseUser(null);
  }, []);

  const startCheckout = useCallback(async (plan: 'monthly' | 'annual') => {
    const res = await api.createCheckoutSession(plan);
    if (res.url) {
      // Navigate top-level hosted Stripe Checkout URL safely
      window.location.assign(res.url);
    }
  }, []);

  const openBillingPortal = useCallback(async () => {
    const res = await api.createPortalSession();
    if (res.url) {
      window.location.assign(res.url);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user: profile,
        profile,
        firebaseUser,
        billingConfig,
        authReady,
        isAdmin,
        isPartner,
        authModalOpen,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signOut,
        refreshProfile,
        startCheckout,
        openBillingPortal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
