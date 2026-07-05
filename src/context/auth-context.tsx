"use client";

import type React from 'react';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User,
  sendPasswordResetEmail as firebaseSendPasswordResetEmail,
} from 'firebase/auth';
import { auth, db } from '@/lib/firebase'; 
import { useRouter } from 'next/navigation';
import { whitelistedEmails } from '@/lib/whitelist';
import { doc, getDoc } from 'firebase/firestore';

export type SubscriptionStatus = 'trial' | 'active' | 'inactive' | 'canceled' | 'expired';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isFetchingProfile: boolean;
  isSubscriptionActive: boolean;
  subscriptionStatus: SubscriptionStatus | null;
  isOnboarded: boolean;
  signUp: (email: string, pass: string) => Promise<User | null>;
  logIn: (email: string, pass: string) => Promise<User | null>;
  signInWithGoogle: () => Promise<User | null>;
  logOut: () => Promise<void>;
  sendPasswordResetEmail: (email: string) => Promise<void>;
  reloadUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFetchingProfile, setIsFetchingProfile] = useState(false);
  const [isSubscriptionActive, setIsSubscriptionActive] = useState(false);
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus | null>(null);
  const [isOnboarded, setIsOnboarded] = useState(false);
  const router = useRouter();

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    }, (error) => {
      console.error("AuthContext Listener Error:", error);
      setLoading(false);
    });

    const timer = setTimeout(() => {
      if (loading) setLoading(false);
    }, 5000);

    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setIsOnboarded(false);
      setIsSubscriptionActive(false);
      setSubscriptionStatus(null);
      return;
    }

    const fetchProfile = async () => {
      if (user.email && whitelistedEmails.includes(user.email)) {
        setIsSubscriptionActive(true);
        setSubscriptionStatus('active');
        setIsOnboarded(true);
        return;
      }

      setIsFetchingProfile(true);
      try {
        const docRef = doc(db, 'users', user.uid);
        const snap = await getDoc(docRef);

        if (snap.exists()) {
          const data = snap.data();
          const status = data.subscriptionStatus || 'inactive';
          const endDate = data.subscriptionEndDate?.toDate() || new Date(0);
          const now = new Date();
          
          setIsOnboarded(data.onboardingComplete === true);
          setSubscriptionStatus(status);
          setIsSubscriptionActive(status === 'active' && endDate > now);
        }
      } catch (err) {
        console.error("Error fetching user profile:", err);
      } finally {
        setIsFetchingProfile(false);
      }
    };

    fetchProfile();
  }, [user]);

  const signUp = useCallback(async (email: string, pass: string): Promise<User | null> => {
    const { createUserWithEmailAndPassword } = await import('firebase/auth');
    const res = await createUserWithEmailAndPassword(auth, email, pass);
    return res.user;
  }, []);

  const logIn = useCallback(async (email: string, pass: string): Promise<User | null> => {
    const { signInWithEmailAndPassword } = await import('firebase/auth');
    const res = await signInWithEmailAndPassword(auth, email, pass);
    return res.user;
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    const { GoogleAuthProvider, signInWithPopup } = await import('firebase/auth');
    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(auth, provider);
    return res.user;
  }, []);

  const logOut = useCallback(async () => {
    await signOut(auth);
    setUser(null);
    router.push('/login');
  }, [router]);

  const sendPasswordResetEmail = useCallback(async (email: string) => {
    return firebaseSendPasswordResetEmail(auth, email);
  }, []);

  const reloadUser = useCallback(async (): Promise<void> => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setUser({ ...auth.currentUser });
    }
  }, []);

  return (
    <AuthContext.Provider value={{
      user, loading, isFetchingProfile, isSubscriptionActive,
      subscriptionStatus, isOnboarded, signUp, logIn,
      signInWithGoogle, logOut, sendPasswordResetEmail, reloadUser
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}