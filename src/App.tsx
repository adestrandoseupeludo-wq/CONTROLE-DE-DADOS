/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, FormEvent } from 'react';
import { 
  Plus, 
  Minus, 
  Trash2, 
  Edit2, 
  TrendingUp, 
  TrendingDown, 
  Wallet,
  Calendar,
  X,
  ChevronLeft,
  ChevronRight,
  Filter,
  BarChart2,
  List as ListIcon,
  Target,
  Flag,
  Download,
  Search,
  Bell,
  BellOff,
  Palette,
  LogOut,
  User as UserIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { format, parseISO, startOfMonth, endOfMonth, isWithinInterval, addMonths, subMonths, eachDayOfInterval } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell,
  AreaChart,
  Area
} from 'recharts';
import { Transaction, TransactionType, DEFAULT_CATEGORIES, Goal } from './types';
import { cn, formatCurrency } from './lib/utils';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signOut,
  User
} from 'firebase/auth';
import { 
  collection, 
  onSnapshot, 
  doc, 
  setDoc, 
  deleteDoc, 
  query, 
  where, 
  orderBy,
  getDoc
} from 'firebase/firestore';

const THEMES = {
  blue: { name: 'Azul', primary: 'bg-blue-600', text: 'text-blue-600', light: 'bg-blue-50', ring: 'focus:ring-blue-500', selection: 'selection:bg-blue-100', hex: '#2563eb' },
  emerald: { name: 'Esmeralda', primary: 'bg-emerald-600', text: 'text-emerald-600', light: 'bg-emerald-50', ring: 'focus:ring-emerald-500', selection: 'selection:bg-emerald-100', hex: '#059669' },
  rose: { name: 'Rosa', primary: 'bg-rose-600', text: 'text-rose-600', light: 'bg-rose-50', ring: 'focus:ring-rose-500', selection: 'selection:bg-rose-100', hex: '#e11d48' },
  violet: { name: 'Violeta', primary: 'bg-violet-600', text: 'text-violet-600', light: 'bg-violet-50', ring: 'focus:ring-violet-500', selection: 'selection:bg-violet-100', hex: '#7c3aed' },
  amber: { name: 'Âmbar', primary: 'bg-amber-600', text: 'text-amber-600', light: 'bg-amber-50', ring: 'focus:ring-amber-500', selection: 'selection:bg-amber-100', hex: '#d97706' },
};

type ThemeKey = keyof typeof THEMES;

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [theme, setTheme] = useState<ThemeKey>('blue');

  const activeTheme = THEMES[theme];

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [goals, setGoals] = useState<Goal[]>([]);

  const [filterMode, setFilterMode] = useState<'month' | 'range'>('month');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  // Auth setup
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUser(user);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const login = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error('Login error:', error);
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Logout error:', error);
    }
  };

  // Firestore Sync
  useEffect(() => {
    if (!user) {
      setTransactions([]);
      setGoals([]);
      return;
    }

    // Transactions listener
    const txQuery = query(
      collection(db, 'transactions'),
      where('userId', '==', user.uid)
    );
    const unsubTx = onSnapshot(txQuery, (snapshot) => {
      const txs = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Transaction));
      setTransactions(txs);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'transactions'));

    // Goals listener
    const goalsQuery = query(
      collection(db, 'goals'),
      where('userId', '==', user.uid)
    );
    const unsubGoals = onSnapshot(goalsQuery, (snapshot) => {
      const gs = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as Goal));
      setGoals(gs);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'goals'));

    // Profile listener
    const unsubProfile = onSnapshot(doc(db, 'profiles', user.uid), (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.theme) setTheme(data.theme as ThemeKey);
        if (data.categories) setCategories(data.categories);
        if (data.notificationsEnabled !== undefined) setNotificationsEnabled(data.notificationsEnabled);
      } else {
        // Initialize profile
        setDoc(doc(db, 'profiles', user.uid), {
          theme: 'blue',
          categories: DEFAULT_CATEGORIES,
          notificationsEnabled: false
        }).catch(err => handleFirestoreError(err, OperationType.CREATE, `profiles/${user.uid}`));
      }
    }, (error) => handleFirestoreError(error, OperationType.GET, `profiles/${user.uid}`));

    return () => {
      unsubTx();
      unsubGoals();
      unsubProfile();
    };
  }, [user]);

  // Sync profile settings back to Firestore when changed locally
  useEffect(() => {
    if (user) {
      setDoc(doc(db, 'profiles', user.uid), {
        theme,
        categories,
        notificationsEnabled
      }, { merge: true }).catch(err => handleFirestoreError(err, OperationType.UPDATE, `profiles/${user.uid}`));
    }
  }, [theme, categories, notificationsEnabled, user]);

  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [rangeStart, setRangeStart] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [rangeEnd, setRangeEnd] = useState(format(endOfMonth(new Date()), 'yyyy-MM-dd'));

  const [viewMode, setViewMode] = useState<'list' | 'chart'>('list');
  const [showModal, setShowModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);

  // Category Management State
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCategoryIndex, setEditingCategoryIndex] = useState<number | null>(null);

  // Goal Form State
  const [goalFormData, setGoalFormData] = useState<Omit<Goal, 'id'>>({
    title: '',
    targetValue: 0,
    currentValue: 0,
    deadline: ''
  });

  // Form State
  const [formData, setFormData] = useState<Omit<Transaction, 'id'>>({
    value: 0,
    category: categories[0] || 'Geral',
    date: format(new Date(), 'yyyy-MM-dd'),
    description: '',
    type: 'expense'
  });

  useEffect(() => {
    if (categories.length > 0 && !categories.includes(formData.category)) {
      setFormData(prev => ({ ...prev, category: categories[0] }));
    }
  }, [categories, formData.category]);

  useEffect(() => {
    // Check for goal notifications
    if (notificationsEnabled && Notification.permission === 'granted') {
      const notifiedGoals = JSON.parse(localStorage.getItem('notifiedGoals') || '{}');
      const now = new Date();
      let changed = false;

      goals.forEach(goal => {
        const progress = (goal.currentValue / goal.targetValue) * 100;
        
        // Notification for 100% completion
        if (progress >= 100 && !notifiedGoals[`${goal.id}_done`]) {
          new Notification('Parabéns! Meta Alcançada!', {
            body: `Você atingiu 100% da sua meta: ${goal.title}`,
            icon: '/favicon.ico'
          });
          notifiedGoals[`${goal.id}_done`] = true;
          changed = true;
        }

        // Notification for near deadline (3 days)
        if (goal.deadline && !notifiedGoals[`${goal.id}_deadline`] && progress < 100) {
          const deadline = parseISO(goal.deadline);
          const diffDays = Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          
          if (diffDays <= 3 && diffDays >= 0) {
            new Notification('Prazo de Meta Próximo', {
              body: `Sua meta "${goal.title}" vence em ${diffDays} dias!`,
              icon: '/favicon.ico'
            });
            notifiedGoals[`${goal.id}_deadline`] = true;
            changed = true;
          }
        }
      });

      if (changed) {
        localStorage.setItem('notifiedGoals', JSON.stringify(notifiedGoals));
      }
    }
  }, [goals, notificationsEnabled]);

  const toggleNotifications = async () => {
    if (!notificationsEnabled) {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setNotificationsEnabled(true);
        new Notification('Notificações Ativadas!', {
          body: 'Você receberá alertas sobre o progresso das suas metas.',
        });
      } else {
        alert('As notificações foram bloqueadas pelo navegador. Por favor, habilite-as nas configurações do site.');
      }
    } else {
      setNotificationsEnabled(false);
    }
  };

  const activeInterval = useMemo(() => {
    if (filterMode === 'month') {
      return { start: startOfMonth(currentMonth), end: endOfMonth(currentMonth) };
    }
    return { start: parseISO(rangeStart), end: parseISO(rangeEnd) };
  }, [filterMode, currentMonth, rangeStart, rangeEnd]);

  const filteredTransactions = useMemo(() => {
    return transactions
      .filter(t => {
        const matchesInterval = isWithinInterval(parseISO(t.date), activeInterval);
        const matchesType = typeFilter === 'all' || t.type === typeFilter;
        const matchesSearch = t.description.toLowerCase().includes(searchTerm.toLowerCase()) || 
                             t.category.toLowerCase().includes(searchTerm.toLowerCase());
        
        return matchesInterval && matchesType && matchesSearch;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, activeInterval, typeFilter, searchTerm]);

  const totals = useMemo(() => {
    return filteredTransactions.reduce((acc, t) => {
      if (t.type === 'income') {
        acc.income += t.value;
        acc.balance += t.value;
      } else {
        acc.expense += t.value;
        acc.balance -= t.value;
      }
      return acc;
    }, { income: 0, expense: 0, balance: 0 });
  }, [filteredTransactions]);

  const categoryChartData = useMemo(() => {
    const expenses = filteredTransactions.filter(t => t.type === 'expense');
    const grouped = expenses.reduce((acc, t) => {
      acc[t.category] = (acc[t.category] || 0) + t.value;
      return acc;
    }, {} as Record<string, number>);

    return Object.entries(grouped)
      .map(([name, value]) => ({ name, value: value as number }))
      .sort((a, b) => b.value - a.value);
  }, [filteredTransactions]);

  const balanceTrendData = useMemo(() => {
    const { start, end } = activeInterval;
    const days = eachDayOfInterval({ start, end });
    
    let runningBalance = 0;
    // Calculate initial balance before this interval
    transactions.forEach(t => {
      if (parseISO(t.date).getTime() < start.getTime()) {
        runningBalance += t.type === 'income' ? t.value : -t.value;
      }
    });

    return days.map(day => {
      const dateStr = format(day, 'yyyy-MM-dd');
      const daysTransactions = filteredTransactions.filter(t => t.date === dateStr);
      
      daysTransactions.forEach(t => {
        runningBalance += t.type === 'income' ? t.value : -t.value;
      });

      return {
        date: format(day, 'dd/MM'),
        balance: runningBalance
      };
    });
  }, [transactions, filteredTransactions, activeInterval]);

  const CHART_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4'];

  const exportToCSV = () => {
    // UTF-8 BOM to ensure Excel opens with correct encoding and semicolon for PT-BR regions
    const headers = ['Data', 'Descrição', 'Categoria', 'Valor', 'Tipo'];
    const rows = filteredTransactions.map(t => [
      format(parseISO(t.date), 'dd/MM/yyyy'),
      t.description || '',
      t.category,
      t.value.toFixed(2).replace('.', ','),
      t.type === 'income' ? 'Entrada' : 'Saída'
    ]);

    const csvContent = "\uFEFF" + [
      headers.join(';'),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(';'))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `transacoes_${format(activeInterval.start, 'yyyyMMdd')}_${format(activeInterval.end, 'yyyyMMdd')}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleOpenModal = (transaction?: Transaction) => {
    if (transaction) {
      setEditingTransaction(transaction);
      setFormData({
        value: transaction.value,
        category: transaction.category,
        date: transaction.date,
        description: transaction.description,
        type: transaction.type
      });
    } else {
      setEditingTransaction(null);
      setFormData({
        value: 0,
        category: categories[0] || 'Geral',
        date: format(new Date(), 'yyyy-MM-dd'),
        description: '',
        type: 'expense'
      });
    }
    setShowModal(true);
  };

  const handleOpenGoalModal = (goal?: Goal) => {
    if (goal) {
      setEditingGoal(goal);
      setGoalFormData({
        title: goal.title,
        targetValue: goal.targetValue,
        currentValue: goal.currentValue,
        deadline: goal.deadline || ''
      });
    } else {
      setEditingGoal(null);
      setGoalFormData({
        title: '',
        targetValue: 0,
        currentValue: 0,
        deadline: ''
      });
    }
    setShowGoalModal(true);
  };

  const handleSaveGoal = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    try {
      if (editingGoal) {
        await setDoc(doc(db, 'goals', editingGoal.id), { ...goalFormData, userId: user.uid }, { merge: true });
      } else {
        const id = crypto.randomUUID();
        await setDoc(doc(db, 'goals', id), { ...goalFormData, id, userId: user.uid });
      }
      setShowGoalModal(false);
      setEditingGoal(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'goals');
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (confirm('Deseja realmente excluir esta meta?')) {
      try {
        await deleteDoc(doc(db, 'goals', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `goals/${id}`);
      }
    }
  };

  const handleSaveCategory = (e: FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;

    if (editingCategoryIndex !== null) {
      const oldName = categories[editingCategoryIndex];
      const updated = [...categories];
      updated[editingCategoryIndex] = newCategoryName.trim();
      setCategories(updated);
      
      // Update transactions with this category
      setTransactions(prev => prev.map(t => t.category === oldName ? { ...t, category: newCategoryName.trim() } : t));
      setEditingCategoryIndex(null);
    } else {
      if (categories.includes(newCategoryName.trim())) {
        alert('Esta categoria já existe!');
        return;
      }
      setCategories(prev => [...prev, newCategoryName.trim()]);
    }
    setNewCategoryName('');
  };

  const handleDeleteCategory = (index: number) => {
    const categoryToDelete = categories[index];
    const hasTransactions = transactions.some(t => t.category === categoryToDelete);
    
    if (hasTransactions) {
      if (!confirm(`Existem transações nesta categoria. Se você a excluir, elas ficarão sem categoria (serão movidas para "${categories[0] === categoryToDelete ? categories[1] || 'Outros' : categories[0]}"). Continuar?`)) {
        return;
      }
      const fallback = categories[0] === categoryToDelete ? categories[1] || 'Outros' : categories[0];
      setTransactions(prev => prev.map(t => t.category === categoryToDelete ? { ...t, category: fallback } : t));
    }
    
    setCategories(prev => prev.filter((_, i) => i !== index));
    if (editingCategoryIndex === index) {
      setEditingCategoryIndex(null);
      setNewCategoryName('');
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    try {
      if (editingTransaction) {
        await setDoc(doc(db, 'transactions', editingTransaction.id), { ...formData, userId: user.uid }, { merge: true });
      } else {
        const id = crypto.randomUUID();
        await setDoc(doc(db, 'transactions', id), { ...formData, id, userId: user.uid });
      }
      setEditingTransaction(null);
      setShowModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'transactions');
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('Deseja realmente excluir esta transação?')) {
      try {
        await deleteDoc(doc(db, 'transactions', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `transactions/${id}`);
      }
    }
  };

  const nextMonth = () => setCurrentMonth(prev => addMonths(prev, 1));
  const prevMonth = () => setCurrentMonth(prev => subMonths(prev, 1));

  return (
    <div className={cn("min-h-screen bg-[#F5F5F7] text-[#1D1D1F] font-sans pb-12 transition-colors", activeTheme.selection)}>
      {authLoading ? (
        <div className="min-h-screen flex items-center justify-center">
          <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
        </div>
      ) : !user ? (
        <div className="min-h-screen flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-md bg-white p-8 rounded-[32px] shadow-xl border border-[#D2D2D7]/50"
          >
            <div className="flex flex-col items-center mb-8">
              <div className={cn("p-4 rounded-3xl text-white mb-4 shadow-lg", activeTheme.primary)}>
                <Wallet size={32} />
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-center">Finanças Pro</h1>
              <p className="text-[#86868B] mt-2">Sua vida financeira, simplificada.</p>
            </div>

            <button 
              onClick={login}
              className={cn(
                "w-full py-4 rounded-2xl text-white font-bold transition-all shadow-lg active:scale-95 flex items-center justify-center gap-3",
                activeTheme.primary
              )}
            >
              <UserIcon size={20} />
              Entrar com Google
            </button>
          </motion.div>
        </div>
      ) : (
        <>
          {/* Header */}
          <header className="bg-white border-b border-[#D2D2D7]/30 sticky top-0 z-40">
            <div className="max-w-4xl mx-auto px-4 py-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={cn("p-1.5 rounded-lg text-white transition-colors", activeTheme.primary)}>
                    <Wallet size={20} />
                  </div>
                  <h1 className="text-xl font-semibold tracking-tight">Finanças</h1>
                </div>

                <div className="flex items-center gap-2">
                  <div className="hidden sm:flex items-center bg-[#F5F5F7] p-1 rounded-full gap-1 mr-2">
                    {(Object.entries(THEMES) as [ThemeKey, typeof THEMES.blue][]).map(([key, value]) => (
                      <button
                        key={key}
                        onClick={() => setTheme(key)}
                        className={cn(
                          "w-6 h-6 rounded-full border-2 transition-all",
                          theme === key ? "border-white scale-110 shadow-sm" : "border-transparent opacity-50 hover:opacity-100"
                        )}
                        style={{ backgroundColor: value.hex }}
                        title={value.name}
                      />
                    ))}
                  </div>

                  <button 
                    onClick={toggleNotifications}
                    className={cn(
                      "p-2 rounded-full transition-all flex items-center gap-2 text-xs font-bold",
                      notificationsEnabled ? cn(activeTheme.light, activeTheme.text) : "bg-[#F5F5F7] text-[#86868B]"
                    )}
                    title={notificationsEnabled ? "Desativar Notificações" : "Ativar Notificações"}
                  >
                    {notificationsEnabled ? <Bell size={18} /> : <BellOff size={18} />}
                    <span className="hidden sm:inline">
                      {notificationsEnabled ? "Alertas On" : "Alertas Off"}
                    </span>
                  </button>

                  <button 
                    onClick={logout}
                    className="p-2 rounded-full hover:bg-rose-50 text-[#86868B] hover:text-rose-600 transition-all flex items-center gap-2 text-xs font-bold"
                    title="Sair"
                  >
                    <LogOut size={18} />
                    <span className="hidden sm:inline">Sair</span>
                  </button>
                </div>

            <div className="flex items-center bg-[#F5F5F7] p-1 rounded-xl">
              <button 
                onClick={() => setFilterMode('month')}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all",
                  filterMode === 'month' ? "bg-white text-black shadow-sm" : "text-[#86868B]"
                )}
              >
                Mês
              </button>
              <button 
                onClick={() => setFilterMode('range')}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all",
                  filterMode === 'range' ? "bg-white text-black shadow-sm" : "text-[#86868B]"
                )}
              >
                Intervalo
              </button>
            </div>
          </div>
          
          <div className="flex items-center justify-center">
            {filterMode === 'month' ? (
              <div className="flex items-center bg-[#F5F5F7] rounded-full px-1 py-1">
                <button onClick={prevMonth} className="p-1.5 hover:bg-white rounded-full transition-colors">
                  <ChevronLeft size={18} />
                </button>
                <span className="px-4 text-sm font-medium min-w-[140px] text-center capitalize">
                  {format(currentMonth, 'MMMM yyyy', { locale: ptBR })}
                </span>
                <button onClick={nextMonth} className="p-1.5 hover:bg-white rounded-full transition-colors">
                  <ChevronRight size={18} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 bg-[#F5F5F7] p-1 rounded-full">
                <input 
                  type="date"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="bg-transparent border-none text-xs font-medium focus:ring-0 px-3 cursor-pointer"
                />
                <span className="text-[#86868B] text-xs">até</span>
                <input 
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="bg-transparent border-none text-xs font-medium focus:ring-0 px-3 cursor-pointer"
                />
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 mt-8 space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white p-6 rounded-3xl border border-[#D2D2D7]/50 shadow-sm"
          >
            <p className="text-sm font-medium text-[#86868B] mb-1">Saldo Total</p>
            <h2 className={cn("text-2xl font-bold tracking-tight", totals.balance >= 0 ? "text-emerald-600" : "text-rose-600")}>
              {formatCurrency(totals.balance)}
            </h2>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="bg-white p-6 rounded-3xl border border-[#D2D2D7]/50 shadow-sm"
          >
            <div className="flex items-center gap-2 text-emerald-600 mb-1">
              <TrendingUp size={16} />
              <p className="text-sm font-medium text-[#86868B]">Receitas</p>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-emerald-600">
              {formatCurrency(totals.income)}
            </h2>
          </motion.div>

          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="bg-white p-6 rounded-3xl border border-[#D2D2D7]/50 shadow-sm"
          >
            <div className="flex items-center gap-2 text-rose-600 mb-1">
              <TrendingDown size={16} />
              <p className="text-sm font-medium text-[#86868B]">Despesas</p>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-rose-600">
              {formatCurrency(totals.expense)}
            </h2>
          </motion.div>
        </div>

        {/* Goals Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <Target size={18} className="text-[#86868B]" />
                Minhas Metas
              </h2>
              {goals.length > 0 && (
                <span className="bg-[#E8E8ED] text-[#1D1D1F] text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-widest">
                  {goals.length} {goals.length === 1 ? 'Meta' : 'Metas'}
                </span>
              )}
            </div>
            <button 
              onClick={() => handleOpenGoalModal()}
              className={cn("px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1", activeTheme.text, `hover:${activeTheme.light}`)}
            >
              <Plus size={16} />
              Adicionar
            </button>
          </div>

          {goals.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-white p-8 rounded-3xl border border-[#D2D2D7]/50 border-dashed text-center"
            >
              <Flag size={32} className="mx-auto mb-2 text-[#D2D2D7]" />
              <p className="text-sm text-[#86868B]">Você ainda não definiu nenhuma meta financeira.</p>
            </motion.div>
          ) : (
            <div className="relative -mx-4 px-4 overflow-hidden">
              <div 
                className="flex gap-4 overflow-x-auto pb-4 scrollbar-none snap-x snap-mandatory"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                {goals.map((goal, index) => {
                  const progress = Math.min((goal.currentValue / goal.targetValue) * 100, 100);
                  return (
                    <motion.div 
                      layout
                      key={goal.id} 
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: index * 0.05 }}
                      whileHover={{ y: -4 }}
                      className="bg-white p-6 rounded-[2.5rem] border border-[#D2D2D7]/50 shadow-sm space-y-4 relative group shrink-0 w-[85vw] sm:w-[320px] md:w-[380px] snap-center transition-shadow hover:shadow-md"
                    >
                      <div className="flex justify-between items-start">
                        <div className="space-y-1">
                          <h3 className="font-bold text-lg tracking-tight text-[#1D1D1F]">{goal.title}</h3>
                          {goal.deadline && (
                            <div className="flex items-center gap-1.5 text-[#86868B]">
                              <Calendar size={12} />
                              <p className="text-[11px] font-medium">
                                Até {format(parseISO(goal.deadline), 'dd/MM/yyyy')}
                              </p>
                            </div>
                          )}
                        </div>
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button 
                            onClick={() => handleOpenGoalModal(goal)} 
                            className={cn("p-2 bg-[#F5F5F7] rounded-full text-[#86868B] hover:bg-white transition-all shadow-sm", `hover:${activeTheme.text}`)}
                          >
                            <Edit2 size={14} />
                          </button>
                          <button 
                            onClick={() => handleDeleteGoal(goal.id)} 
                            className="p-2 bg-[#F5F5F7] rounded-full text-[#86868B] hover:text-rose-600 hover:bg-white transition-all shadow-sm"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div className="flex justify-between items-baseline">
                          <span className={cn("text-2xl font-black tabular-nums transition-colors", activeTheme.text)}>
                            {formatCurrency(goal.currentValue)}
                          </span>
                          <span className="text-xs font-semibold text-[#86868B]">
                            Alvo: {formatCurrency(goal.targetValue)}
                          </span>
                        </div>
                        
                        <div className="relative">
                          <div className="h-3 w-full bg-[#F5F5F7] rounded-full overflow-hidden">
                            <motion.div 
                              initial={{ width: 0 }}
                              animate={{ width: `${progress}%` }}
                              transition={{ type: 'spring', bounce: 0, duration: 1 }}
                              className={cn("h-full rounded-full transition-all", activeTheme.primary)}
                            />
                          </div>
                          {progress >= 100 && (
                            <motion.div 
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              className="absolute -top-1 -right-1 bg-emerald-500 text-white p-1 rounded-full shadow-lg border-2 border-white"
                            >
                              <Plus size={10} className="rotate-45" />
                            </motion.div>
                          )}
                        </div>
                        
                        <div className="flex justify-between items-center">
                          <p className={cn("text-[10px] font-black uppercase tracking-[0.1em] transition-colors", activeTheme.text)}>
                            {progress.toFixed(0)}% Alcançado
                          </p>
                          <div className="flex gap-0.5">
                            {[1, 2, 3, 4, 5].map((dot) => (
                              <div 
                                key={dot} 
                                className={cn(
                                  "w-1.5 h-1 rounded-full transition-all",
                                  progress >= (dot * 20) ? activeTheme.primary : "bg-[#D2D2D7]"
                                )}
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Transactions Section */}
        <div className="space-y-4">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center bg-white p-1 rounded-2xl border border-[#D2D2D7]/50 shadow-sm w-fit">
                <button 
                  onClick={() => setViewMode('list')}
                  className={cn(
                    "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all",
                    viewMode === 'list' ? "bg-black text-white" : "text-[#86868B] hover:text-black"
                  )}
                >
                  <ListIcon size={18} />
                  Lista
                </button>
                <button 
                  onClick={() => setViewMode('chart')}
                  className={cn(
                    "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all",
                    viewMode === 'chart' ? "bg-black text-white" : "text-[#86868B] hover:text-black"
                  )}
                >
                  <BarChart2 size={18} />
                  Gráficos
                </button>
              </div>

              <div className="flex flex-wrap gap-2">
                <button 
                  onClick={exportToCSV}
                  className="bg-white border border-[#D2D2D7]/50 text-[#1D1D1F] px-4 py-2 rounded-full text-sm font-medium hover:bg-[#F5F5F7] transition-all flex items-center gap-2 disabled:opacity-50"
                  title="Exportar para CSV"
                  disabled={filteredTransactions.length === 0}
                >
                  <Download size={18} />
                  Exportar
                </button>
                <button 
                  onClick={() => setShowCategoryModal(true)}
                  className="bg-white border border-[#D2D2D7]/50 text-[#1D1D1F] px-4 py-2 rounded-full text-sm font-medium hover:bg-[#F5F5F7] transition-all"
                >
                  Categorias
                </button>
                <button 
                  onClick={() => handleOpenModal()}
                  className="bg-black text-white px-4 py-2 rounded-full text-sm font-medium flex items-center gap-2 hover:bg-[#1D1D1F] transition-all hover:scale-105 active:scale-95"
                >
                  <Plus size={18} />
                  Nova Transação
                </button>
              </div>
            </div>

            {/* Filters and Search Row */}
            <div className="flex flex-col md:flex-row gap-4 items-center">
              <div className="flex items-center bg-white p-1 rounded-2xl border border-[#D2D2D7]/50 shadow-sm w-full md:w-auto overflow-x-auto shrink-0">
                <button 
                  onClick={() => setTypeFilter('all')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    typeFilter === 'all' ? "bg-[#F5F5F7] text-black" : "text-[#86868B]"
                  )}
                >
                  Todos
                </button>
                <button 
                  onClick={() => setTypeFilter('income')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    typeFilter === 'income' ? "bg-emerald-50 text-emerald-600" : "text-[#86868B]"
                  )}
                >
                  Entradas
                </button>
                <button 
                  onClick={() => setTypeFilter('expense')}
                  className={cn(
                    "px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                    typeFilter === 'expense' ? "bg-rose-50 text-rose-600" : "text-[#86868B]"
                  )}
                >
                  Saídas
                </button>
              </div>

              <div className="relative w-full">
                <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868B]" />
                <input 
                  type="text" 
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por descrição ou categoria..."
                  className={cn("w-full bg-white border border-[#D2D2D7]/50 rounded-2xl py-3 pl-12 pr-4 text-sm transition-all outline-none shadow-sm focus:ring-2", activeTheme.ring)}
                />
                {searchTerm && (
                  <button 
                    onClick={() => setSearchTerm('')}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-black"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <AnimatePresence mode="wait">
            {viewMode === 'list' ? (
              <motion.div 
                key="list"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 10 }}
                className="bg-white rounded-3xl border border-[#D2D2D7]/50 shadow-sm overflow-hidden"
              >
                {filteredTransactions.length === 0 ? (
                  <div className="p-12 text-center text-[#86868B]">
                    <Calendar size={48} className="mx-auto mb-4 opacity-20" />
                    <p>Nenhuma transação encontrada para este mês.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#D2D2D7]/30">
                    {filteredTransactions.map((t) => (
                      <motion.div 
                        layout
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        key={t.id} 
                        className="p-4 flex items-center justify-between hover:bg-[#F5F5F7]/50 transition-colors group"
                      >
                        <div className="flex items-center gap-4">
                          <div className={cn(
                            "w-10 h-10 rounded-full flex items-center justify-center shrink-0",
                            t.type === 'income' ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                          )}>
                            {t.type === 'income' ? <Plus size={20} /> : <Minus size={20} />}
                          </div>
                          <div>
                            <p className="font-medium text-[15px]">{t.description || t.category}</p>
                            <div className="flex items-center gap-2 text-xs text-[#86868B]">
                              <span>{t.category}</span>
                              <span>•</span>
                              <span>{format(parseISO(t.date), 'dd MMM', { locale: ptBR })}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4">
                          <span className={cn(
                            "font-semibold text-[15px]",
                            t.type === 'income' ? "text-emerald-600" : "text-rose-600"
                          )}>
                            {t.type === 'income' ? '+' : '-'} {formatCurrency(t.value)}
                          </span>
                          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button 
                              onClick={() => handleOpenModal(t)}
                              className={cn("p-2 text-[#86868B] transition-colors", `hover:${activeTheme.text}`)}
                            >
                              <Edit2 size={16} />
                            </button>
                            <button 
                              onClick={() => handleDelete(t.id)}
                              className="p-2 text-[#86868B] hover:text-rose-600 transition-colors"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </motion.div>
            ) : (
              <motion.div 
                key="chart"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
                className="grid grid-cols-1 md:grid-cols-2 gap-6"
              >
                {/* Gauge/Category Chart */}
                <div className="bg-white p-6 rounded-3xl border border-[#D2D2D7]/50 shadow-sm space-y-4">
                  <h3 className="font-semibold text-[#86868B] text-sm uppercase tracking-wider">Despesas por Categoria</h3>
                  <div className="h-[300px]">
                    {categoryChartData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={categoryChartData} layout="vertical" margin={{ left: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#F5F5F7" />
                          <XAxis type="number" hide />
                          <YAxis 
                            type="category" 
                            dataKey="name" 
                            axisLine={false} 
                            tickLine={false} 
                            tick={{ fontSize: 12, fill: '#1D1D1F' }} 
                            width={100}
                          />
                          <Tooltip 
                            contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                            formatter={(value: any) => formatCurrency(value)}
                          />
                          <Bar dataKey="value" radius={[0, 8, 8, 0]}>
                            {categoryChartData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="h-full flex items-center justify-center text-[#86868B] text-sm">Sem dados de despesas</div>
                    )}
                  </div>
                </div>

                {/* Balance Trend Area Chart */}
                <div className="bg-white p-6 rounded-3xl border border-[#D2D2D7]/50 shadow-sm space-y-4">
                  <h3 className="font-semibold text-[#86868B] text-sm uppercase tracking-wider">Evolução do Saldo</h3>
                  <div className="h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={balanceTrendData}>
                        <defs>
                          <linearGradient id="colorBalance" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={activeTheme.hex} stopOpacity={0.1}/>
                            <stop offset="95%" stopColor={activeTheme.hex} stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F5F5F7" />
                        <XAxis 
                          dataKey="date" 
                          axisLine={false} 
                          tickLine={false} 
                          tick={{ fontSize: 10, fill: '#86868B' }}
                        />
                        <YAxis 
                          axisLine={false} 
                          tickLine={false} 
                          tick={{ fontSize: 10, fill: '#86868B' }}
                          tickFormatter={(value) => `R$${value}`}
                        />
                        <Tooltip 
                          contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                          formatter={(value: any) => formatCurrency(value)}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="balance" 
                          stroke={activeTheme.hex} 
                          strokeWidth={3}
                          fillOpacity={1} 
                          fill="url(#colorBalance)" 
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Modal Form */}
      <AnimatePresence>
        {showModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowModal(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative bg-white w-full max-w-md rounded-[2.5rem] shadow-2xl p-8 overflow-hidden"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xl font-bold tracking-tight">
                  {editingTransaction ? 'Editar Transação' : 'Nova Transação'}
                </h3>
                <button onClick={() => setShowModal(false)} className="p-2 text-[#86868B] hover:text-black">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Valor</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[#86868B] font-medium">R$</span>
                    <input 
                      type="number" 
                      step="0.01"
                      required
                      value={formData.value || ''}
                      onChange={(e) => setFormData({ ...formData, value: parseFloat(e.target.value) || 0 })}
                      placeholder="0,00"
                      className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 pl-12 pr-4 transition-all font-semibold text-lg focus:ring-2", activeTheme.ring)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Data</label>
                    <input 
                      type="date" 
                      required
                      value={formData.date}
                      onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                      className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Tipo</label>
                    <div className="bg-[#F5F5F7] p-1 rounded-2xl flex">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, type: 'income' })}
                        className={cn(
                          "flex-1 py-3 rounded-xl text-xs font-bold transition-all",
                          formData.type === 'income' ? "bg-white text-emerald-600 shadow-sm" : "text-[#86868B]"
                        )}
                      >
                        Receita
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, type: 'expense' })}
                        className={cn(
                          "flex-1 py-3 rounded-xl text-xs font-bold transition-all",
                          formData.type === 'expense' ? "bg-white text-rose-600 shadow-sm" : "text-[#86868B]"
                        )}
                      >
                        Despesa
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Categoria</label>
                  <select 
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm appearance-none focus:ring-2", activeTheme.ring)}
                  >
                    {categories.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Descrição</label>
                  <input 
                    type="text" 
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Ex: Aluguel, Supermercado..."
                    className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                  />
                </div>

                <button 
                  type="submit"
                  className="w-full bg-black text-white py-4 rounded-2xl font-bold text-lg hover:bg-[#1D1D1F] transition-all active:scale-[0.98] mt-4"
                >
                  Salvar
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {showGoalModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGoalModal(false)}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative bg-white w-full max-w-md rounded-[2.5rem] shadow-2xl p-8"
            >
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xl font-bold tracking-tight">
                  {editingGoal ? 'Editar Meta' : 'Nova Meta Financeira'}
                </h3>
                <button onClick={() => setShowGoalModal(false)} className="p-2 text-[#86868B] hover:text-black">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveGoal} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Título da Meta</label>
                  <input 
                    type="text" 
                    required
                    value={goalFormData.title}
                    onChange={(e) => setGoalFormData({ ...goalFormData, title: e.target.value })}
                    placeholder="Ex: Viagem para o Japão"
                    className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Valor Objetivo</label>
                    <input 
                      type="number" 
                      required
                      value={goalFormData.targetValue || ''}
                      onChange={(e) => setGoalFormData({ ...goalFormData, targetValue: parseFloat(e.target.value) || 0 })}
                      placeholder="0,00"
                      className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Já Economizado</label>
                    <input 
                      type="number" 
                      required
                      value={goalFormData.currentValue || ''}
                      onChange={(e) => setGoalFormData({ ...goalFormData, currentValue: parseFloat(e.target.value) || 0 })}
                      placeholder="0,00"
                      className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#86868B] uppercase tracking-wider px-1">Prazo (Opcional)</label>
                  <input 
                    type="date" 
                    value={goalFormData.deadline}
                    onChange={(e) => setGoalFormData({ ...goalFormData, deadline: e.target.value })}
                    className={cn("w-full bg-[#F5F5F7] border-none rounded-2xl py-4 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                  />
                </div>

                <button 
                  type="submit"
                  className="w-full bg-black text-white py-4 rounded-2xl font-bold text-lg hover:bg-[#1D1D1F] transition-all active:scale-[0.98] mt-4"
                >
                  Salvar Meta
                </button>
              </form>
            </motion.div>
          </div>
        )}

        {showCategoryModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowCategoryModal(false);
                setEditingCategoryIndex(null);
                setNewCategoryName('');
              }}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative bg-white w-full max-w-md rounded-[2.5rem] shadow-2xl p-8 max-h-[80vh] flex flex-col"
            >
              <div className="flex items-center justify-between mb-6 shrink-0">
                <h3 className="text-xl font-bold tracking-tight">Gerenciar Categorias</h3>
                <button 
                  onClick={() => {
                    setShowCategoryModal(false);
                    setEditingCategoryIndex(null);
                    setNewCategoryName('');
                  }} 
                  className="p-2 text-[#86868B] hover:text-black"
                >
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleSaveCategory} className="mb-6 shrink-0">
                <div className="flex gap-2">
                  <input 
                    type="text"
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Nome da categoria..."
                    className={cn("flex-1 bg-[#F5F5F7] border-none rounded-xl py-3 px-4 transition-all text-sm focus:ring-2", activeTheme.ring)}
                  />
                  <button 
                    type="submit"
                    className="bg-black text-white px-4 rounded-xl font-bold text-sm hover:bg-[#1D1D1F] transition-colors"
                  >
                    {editingCategoryIndex !== null ? 'Salvar' : 'Adicionar'}
                  </button>
                </div>
              </form>

              <div className="flex-1 overflow-y-auto pr-2 space-y-2">
                {categories.map((c, i) => (
                  <div key={c} className="flex items-center justify-between p-3 bg-[#F5F5F7] rounded-xl group">
                    <span className="text-sm font-medium">{c}</span>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button 
                        onClick={() => {
                          setEditingCategoryIndex(i);
                          setNewCategoryName(c);
                        }}
                        className={cn("p-1.5 text-[#86868B] transition-colors", `hover:${activeTheme.text}`)}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button 
                        onClick={() => handleDeleteCategory(i)}
                        className="p-1.5 text-[#86868B] hover:text-rose-600 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      </>
      )}
    </div>
  );
}
