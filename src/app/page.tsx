"use client";

import type React from 'react';
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useRouter } from 'next/navigation';

// UI Components
import { AppLayout } from "@/components/layout/app-layout";
import { Skeleton } from "@/components/ui/skeleton";
import { WelcomeScreen } from '@/components/welcome-screen';

// Dashboard Components
import { SummarySection } from "@/components/dashboard/summary-section";
import { RecentTransactionsSection } from "@/components/dashboard/recent-transactions-section";
import { QuickActionsSection } from '@/components/dashboard/quick-actions-section';
import { ExpenseCategoryChart } from '@/components/dashboard/charts/expense-category-chart';
import { SmartAdd } from '@/components/dashboard/smart-add';

// Types & Data
import type { Transaction, DisplayCategory, DisplayPaymentMethod } from "@/types";
import { CATEGORIES as defaultCategories, PAYMENT_METHODS as defaultPaymentMethods } from '@/types';

// Hooks & Contexts
import { useAuth } from '@/context/auth-context';
import { useLanguage } from '@/context/language-context';
import { useDateNavigation } from '@/context/date-navigation-context';
import { useToast } from "@/hooks/use-toast";

// Firebase & Date-fns
import { db } from '@/lib/firebase';
import { collection, query, onSnapshot, doc, Timestamp, addDoc, serverTimestamp, runTransaction, getDocs, setDoc, writeBatch, getDocFromCache, getDoc } from "firebase/firestore";
import {
  format as formatDateFns,
  parseISO as parseISODateFns,
  parse as parseDateFns,
  startOfMonth,
  differenceInCalendarMonths,
} from 'date-fns';
import { ptBR, enUS } from 'date-fns/locale';


export default function HomePage() {
  const { user, loading: authLoading } = useAuth();

  // Show WelcomeScreen if not logged in
  if (!user && !authLoading) {
    return <WelcomeScreen />;
  }

  // Show loading while checking auth
  if (authLoading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center">
        <div className="text-white text-center">
          <div className="w-8 h-8 animate-spin rounded-full border-4 border-white border-t-transparent mx-auto mb-4"></div>
          <p>Carregando...</p>
        </div>
      </div>
    );
  }

  // Rest of the dashboard component for logged-in users
  return <DashboardPage />;
}

function DashboardPage() {
  const { user, loading: authLoading, isSubscriptionActive } = useAuth();
  const userId = user?.uid;
  const router = useRouter();
  const { translate, language } = useLanguage();
  const { displayedDate } = useDateNavigation();
  const { toast } = useToast();

  const effectMountedRef = useRef(true);

  // State Management
  const [allTransactions, setAllTransactions] = useState<Transaction[]>([]);
  const [allUserCategories, setAllUserCategories] = useState<DisplayCategory[]>([...defaultCategories]);
  const [allUserPaymentMethods, setAllUserPaymentMethods] = useState<DisplayPaymentMethod[]>([...defaultPaymentMethods]);
  const [monthlyBudget, setMonthlyBudget] = useState<number>(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isClient, setIsClient] = useState(false);
  
  const [isIncomeExpanded, setIsIncomeExpanded] = useState(false);
  const [isExpenseExpanded, setIsExpenseExpanded] = useState(false);
  
  const [extractedTransaction, setExtractedTransaction] = useState<any>(null);

  useEffect(() => {
    setIsClient(true);
    effectMountedRef.current = true;
    return () => { effectMountedRef.current = false; };
  }, []);

  const displayedMonthYearLabel = useMemo(() => {
    return formatDateFns(displayedDate, 'MMMM yyyy', { locale: language === 'pt' ? ptBR : enUS });
  }, [displayedDate, language]);
  
  const targetEffectiveMonth = useMemo(() => {
      return formatDateFns(displayedDate, "yyyy-MM");
  }, [displayedDate]);

  useEffect(() => {
    if (!userId || authLoading || !isClient) return;

    setIsLoading(true);
    const unsubscribes: (() => void)[] = [];

    const transactionsColRef = collection(db, 'users', userId, 'transactions');
    const unsubTx = onSnapshot(query(transactionsColRef), (querySnapshot) => {
      if (!effectMountedRef.current) return;
      const fetchedTransactions = querySnapshot.docs.map(docSnap => {
        const data = docSnap.data();
        let dateString = data.date;
        let effectiveMonthString = data.effectiveMonth;
        let recurrenceEndDateString = data.recurrenceEndDate;

        if (data.recurrenceEndDate && data.recurrenceEndDate instanceof Timestamp) {
          recurrenceEndDateString = formatDateFns(data.recurrenceEndDate.toDate(), "yyyy-MM-dd");
        }

        if (data.date && data.date instanceof Timestamp) {
          dateString = formatDateFns(data.date.toDate(), "yyyy-MM-dd");
        } else if (typeof data.date === 'string') {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) {
                try { dateString = formatDateFns(parseISODateFns(data.date), "yyyy-MM-dd"); } catch {
                    try { dateString = formatDateFns(new Date(data.date), "yyyy-MM-dd"); } catch { dateString = formatDateFns(new Date(), "yyyy-MM-dd"); }
                }
            }
        } else { dateString = formatDateFns(new Date(), "yyyy-MM-dd"); }

        if (!effectiveMonthString || !/^\d{4}-\d{2}$/.test(effectiveMonthString)) {
          effectiveMonthString = formatDateFns(parseDateFns(dateString, "yyyy-MM-dd", new Date()), "yyyy-MM");
        }

        return { ...data, id: docSnap.id, date: dateString, effectiveMonth: effectiveMonthString, isRecurring: data.isRecurring === true, recurrenceEndDate: recurrenceEndDateString } as Transaction;
      });
      setAllTransactions(fetchedTransactions);
      setIsLoading(false);
    }, (error) => {
      if (!navigator.onLine) {
        console.warn("Transactions: Offline mode, using cache.");
        return;
      }
      console.error("Dashboard: Error fetching transactions:", error);
      toast({ title: "Error", description: "Could not fetch transactions.", variant: "destructive" });
    });
    unsubscribes.push(unsubTx);

    const preferencesDocRef = doc(db, 'users', userId, 'preferences', 'userPreferences');
    const unsubPrefs = onSnapshot(preferencesDocRef, async (docSnap) => {
      if (!effectMountedRef.current) return;
      let finalCategories: DisplayCategory[] = [];
      let finalPaymentMethods: DisplayPaymentMethod[] = [];
      
      const predefinedCategoriesMap = new Map(defaultCategories.map(cat => [cat.name.toLowerCase(), { ...cat }]));
      const predefinedPaymentMethodsMap = new Map(defaultPaymentMethods.map(pm => [pm.name.toLowerCase(), { ...pm }]));

      if (docSnap.exists()) {
        const prefsData = docSnap.data();
        const userDefinedCategoriesFromPrefs = prefsData.userDefinedCategories || [];
        const deselectedPredefinedCatNames = new Set((prefsData.deselectedPredefinedCategories || []).map((name: string) => name.toLowerCase()));

        predefinedCategoriesMap.forEach((pCat, pCatNameLower) => {
          const customOverride = userDefinedCategoriesFromPrefs.find((udc: any) => udc.name.toLowerCase() === pCatNameLower);
          if (customOverride) {
            if(!deselectedPredefinedCatNames.has(pCatNameLower)){
                 finalCategories.push({ ...pCat, ...customOverride });
            }
          } else if (!deselectedPredefinedCatNames.has(pCatNameLower)) {
            finalCategories.push({ ...pCat });
          }
        });
        userDefinedCategoriesFromPrefs.forEach((customCat: any) => {
          if (!finalCategories.some(fc => fc.name.toLowerCase() === customCat.name.toLowerCase())) {
            finalCategories.push(customCat);
          }
        });
        if (finalCategories.length === 0 && defaultCategories.length > 0) {
          finalCategories = [...defaultCategories]; 
        }
        setAllUserCategories(finalCategories);

        const userDefinedPaymentMethodsFromPrefs = prefsData.userDefinedPaymentMethods || [];
        const deselectedPredefinedPmNames = new Set((prefsData.deselectedPredefinedPaymentMethods || []).map((name: string) => name.toLowerCase()));
        
        predefinedPaymentMethodsMap.forEach((pMethod, pMethodNameLower) => {
          const customOverride = userDefinedPaymentMethodsFromPrefs.find((udpm: any) => udpm.name.toLowerCase() === pMethodNameLower);
          if (customOverride) {
            if(!deselectedPredefinedPmNames.has(pMethodNameLower)){
                 finalPaymentMethods.push({ ...pMethod, ...customOverride });
            }
          } else if (!deselectedPredefinedPmNames.has(pMethodNameLower)) {
            finalPaymentMethods.push({ ...pMethod });
          }
        });
        userDefinedPaymentMethodsFromPrefs.forEach((customMethod: any) => {
          if (!finalPaymentMethods.some(fpm => fpm.name.toLowerCase() === customMethod.name.toLowerCase())) {
            finalPaymentMethods.push(customMethod);
          }
        });
        if (finalPaymentMethods.length === 0 && defaultPaymentMethods.length > 0) {
          finalPaymentMethods = [...defaultPaymentMethods]; 
        }
        setAllUserPaymentMethods(finalPaymentMethods);
      } else {
        setAllUserCategories([...defaultCategories]);
        setAllUserPaymentMethods([...defaultPaymentMethods]);
      }
    }, (error) => {
      if (!navigator.onLine) return;
      console.error("Error fetching preferences:", error);
    });
    unsubscribes.push(unsubPrefs);

    return () => unsubscribes.forEach(unsub => unsub());
  }, [userId, authLoading, isClient, toast]);

  useEffect(() => {
    if (!userId || !isClient) return;

    const loadBudget = async () => {
      const budgetDocRef = doc(db, 'users', userId, 'budgets', targetEffectiveMonth);
      try {
        const snap = await getDoc(budgetDocRef);
        if (snap.exists() && effectMountedRef.current) {
          setMonthlyBudget(snap.data().amount || 0);
        } else if (effectMountedRef.current) {
          setMonthlyBudget(0);
        }
      } catch (error) {
        if (!navigator.onLine) {
          try {
            const cachedSnap = await getDocFromCache(budgetDocRef);
            if (cachedSnap.exists() && effectMountedRef.current) {
              setMonthlyBudget(cachedSnap.data().amount || 0);
            }
          } catch (e) {}
          return;
        }
        console.error("Error fetching budget:", error);
      }
    };
    
    loadBudget();
  }, [userId, targetEffectiveMonth, isClient]);

  const handleSaveTransaction = useCallback(async (transactionData: Omit<Transaction, "id" | "userId" | "createdAt" | "updatedAt">, id?:string) => {
      if (!userId) throw new Error("User not authenticated");
      
      const sanitizedData = { ...transactionData };
      Object.keys(sanitizedData).forEach(key => {
        if ((sanitizedData as any)[key] === undefined) {
          delete (sanitizedData as any)[key];
        }
      });

      const docData = { ...sanitizedData, userId, updatedAt: serverTimestamp() };

      try {
          await runTransaction(db, async (transaction) => {
              if (id) {
                  transaction.update(doc(db, 'users', userId, 'transactions', id), docData);
              } else {
                  const newDocRef = doc(collection(db, 'users', userId, 'transactions'));
                  transaction.set(newDocRef, { ...docData, createdAt: serverTimestamp() });
              }
          });
          toast({ title: "Success", description: "Transaction saved successfully." });
      } catch (error) {
          console.error("Error saving transaction: ", error);
          toast({ title: "Error", description: "Failed to save transaction.", variant: "destructive" });
          throw error;
      }
  }, [userId, toast]);

  const transactionsForDisplayedPeriod = useMemo(() => {
    const firstDayOfDisplayedMonth = startOfMonth(displayedDate);
    return allTransactions.filter(t => {
      if (t.expenseType === 'installment' && t.installments) {
        const seriesStartDate = parseDateFns(t.effectiveMonth + "-01", "yyyy-MM-dd", new Date());
        const monthDiff = differenceInCalendarMonths(firstDayOfDisplayedMonth, startOfMonth(seriesStartDate));
        return monthDiff >= 0 && monthDiff < t.installments;
      }
      if (t.isRecurring) {
        const seriesStartDate = parseDateFns(t.effectiveMonth + "-01", "yyyy-MM-dd", new Date());
        const hasEnded = t.recurrenceEndDate && firstDayOfDisplayedMonth > parseDateFns(t.recurrenceEndDate, 'yyyy-MM-dd', new Date());
        return firstDayOfDisplayedMonth >= startOfMonth(seriesStartDate) && !hasEnded;
      }
      return t.effectiveMonth === targetEffectiveMonth;
    });
  }, [allTransactions, displayedDate, targetEffectiveMonth]);

  const allIncomesForPeriod = useMemo(() => transactionsForDisplayedPeriod.filter(t => t.type === 'income').sort((a, b) => parseDateFns(b.date, "yyyy-MM-dd", new Date()).getTime() - parseDateFns(a.date, "yyyy-MM-dd", new Date()).getTime()), [transactionsForDisplayedPeriod]);
  const allExpensesForPeriod = useMemo(() => transactionsForDisplayedPeriod.filter(t => t.type === 'expense').sort((a, b) => parseDateFns(b.date, "yyyy-MM-dd", new Date()).getTime() - parseDateFns(a.date, "yyyy-MM-dd", new Date()).getTime()), [transactionsForDisplayedPeriod]);

  const displayedIncomes = useMemo(() => isIncomeExpanded ? allIncomesForPeriod : allIncomesForPeriod.slice(0, 5), [allIncomesForPeriod, isIncomeExpanded]);
  const displayedExpenses = useMemo(() => isExpenseExpanded ? allExpensesForPeriod : allExpensesForPeriod.slice(0, 5), [allExpensesForPeriod, isExpenseExpanded]);

  if (!isClient || authLoading || isLoading) {
    return (
      <AppLayout>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-lg" />)}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 mt-6">
          <Skeleton className="h-80 w-full rounded-lg" />
          <Skeleton className="h-80 w-full rounded-lg" />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-6">
        <SummarySection 
          transactionsForDisplayedPeriod={transactionsForDisplayedPeriod} 
          monthlyBudget={monthlyBudget}
          displayedMonthYearLabel={displayedMonthYearLabel}
        />
        <SmartAdd 
          onQuickAdd={(data) => setExtractedTransaction(data)} 
          onBatchApprove={async (transactions) => {
            if (!userId) throw new Error("User not authenticated");
            const batch = writeBatch(db);
            const transactionsColRef = collection(db, 'users', userId, 'transactions');
            for (const tx of transactions) {
              const newDocRef = doc(transactionsColRef);
              batch.set(newDocRef, {
                ...tx,
                type: 'expense',
                userId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
                effectiveMonth: formatDateFns(displayedDate, "yyyy-MM"),
              });
            }
            await batch.commit();
          }}
          disabled={!isSubscriptionActive}
          userCategories={allUserCategories}
          userPaymentMethods={allUserPaymentMethods}
        />
        
        <QuickActionsSection 
          onSave={handleSaveTransaction}
          currentDisplayedDate={displayedDate}
          userCategories={allUserCategories}
          userPaymentMethods={allUserPaymentMethods}
          isSubscriptionActive={isSubscriptionActive}
          preFilledTransaction={extractedTransaction}
          onClearPreFilled={() => setExtractedTransaction(null)}
        />

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <RecentTransactionsSection
            title={translate({ en: "Recent Incomes", pt: "Receitas Recentes" })}
            description={`${translate({ en: 'Your latest income for', pt: 'Suas últimas entradas de receita para' })} ${displayedMonthYearLabel}`}
            transactions={displayedIncomes}
            allUserCategories={allUserCategories}
            type="income"
            onSeeMore={() => setIsIncomeExpanded(!isIncomeExpanded)}
            isExpanded={isIncomeExpanded}
            totalItemsForMonth={allIncomesForPeriod.length}
          />
          <RecentTransactionsSection
            title={translate({ en: "Recent Expenses", pt: "Despesas Recentes" })}
            description={`${translate({ en: 'Your latest expenses for', pt: 'Suas últimas entradas de despesa para' })} ${displayedMonthYearLabel}`}
            transactions={displayedExpenses}
            allUserCategories={allUserCategories}
            type="expense"
            onSeeMore={() => setIsExpenseExpanded(!isExpenseExpanded)}
            isExpanded={isExpenseExpanded}
            totalItemsForMonth={allExpensesForPeriod.length}
          />
        </div>
        
        <div className="grid grid-cols-1 gap-6">
          <ExpenseCategoryChart 
            transactions={allExpensesForPeriod} 
            allUserCategories={allUserCategories} 
          />
        </div>
      </div>
    </AppLayout>
  );
}
