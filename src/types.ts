export type TransactionType = 'income' | 'expense';

export interface Transaction {
  id: string;
  value: number;
  category: string;
  date: string; // ISO format
  description: string;
  type: TransactionType;
}

export interface Goal {
  id: string;
  title: string;
  targetValue: number;
  currentValue: number;
  deadline?: string;
}

export const DEFAULT_CATEGORIES = [
  'Alimentação',
  'Lazer',
  'Saúde',
  'Transporte',
  'Educação',
  'Moradia',
  'Salário',
  'Investimentos',
  'Outros'
];
