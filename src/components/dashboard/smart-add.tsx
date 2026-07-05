"use client";

import React, { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Camera, Image as ImageIcon, Check, Trash2, Loader2, Sparkles, ArrowRight, Edit2, Save, X, CalendarIcon, CreditCard, Tag } from "lucide-react";
import { useLanguage } from "@/context/language-context";
import { useToast } from "@/hooks/use-toast";
import { cn, formatCurrency } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { format as formatDateFns, parse as parseDateFns } from "date-fns";
import { ptBR } from 'date-fns/locale';

const baseUrl = '';

interface PendingTransaction {
  id: string;
  amount: number;
  date: string;
  establishment: string;
  category: string;
  confidence: number;
  description: string;
  paymentMethod?: string;
  expenseNature?: 'fixed' | 'variable';
  type: 'expense' | 'income';
}

interface SmartAddProps {
  onQuickAdd?: (extractedData: any) => void;
  onBatchApprove: (transactions: PendingTransaction[]) => Promise<void>;
  disabled?: boolean;
  userCategories?: any[];
  userPaymentMethods?: any[];
}

export function SmartAdd({ onBatchApprove, disabled, userCategories = [], userPaymentMethods = [] }: SmartAddProps) {
  const { translate, language } = useLanguage();
  const { toast } = useToast();
  
  const [text, setText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingList, setPendingList] = useState<PendingTransaction[]>([]);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  
  // State for item editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<PendingTransaction>>({});

  const handleCapture = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = async (event) => {
          const base64 = (event.target?.result as string).split(',')[1];
          await processImage(base64, file.type);
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

  const processImage = async (base64Image: string, mimeType: string = "image/jpeg") => {
    setIsProcessingImage(true);
    try {
      const response = await fetch(`${baseUrl}/api/ocr`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: base64Image, mimeType }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || "Falha ao analisar imagem");
      }

      const result = await response.json();
      
      if (result.success && result.data && result.data.transactions) {
        const newTransactions: PendingTransaction[] = result.data.transactions.map((tx: any) => ({
          id: `ocr_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          amount: tx.amount,
          date: tx.date,
          establishment: tx.establishment,
          category: tx.category,
          confidence: 1.0,
          description: tx.establishment,
          paymentMethod: userPaymentMethods[0]?.name || 'Credit Card',
          expenseNature: 'variable',
          type: 'expense'
        }));

        setPendingList((prev) => [...newTransactions, ...prev]);
        
        toast({
          title: translate({ en: "Statement processed", pt: "Extrato analisado" }),
          description: translate({ 
            en: `Found ${newTransactions.length} transactions.`, 
            pt: `Encontradas ${newTransactions.length} transações.` 
          }),
        });
      }
    } catch (error: any) {
      console.error("[OCR Error]:", error);
      toast({
        title: translate({ en: "Error", pt: "Erro" }),
        description: error.message || translate({ en: "Could not process image", pt: "Não foi possível processar a imagem" }),
        variant: "destructive",
      });
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleExtractText = async () => {
    if (!text.trim()) return;

    setIsLoading(true);
    try {
      const res = await fetch(`${baseUrl}/api/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          text: text.trim(),
          language: 'pt',
          categories: userCategories,
          paymentMethods: userPaymentMethods
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Erro ao processar texto");
      }
      
      const result = await res.json();

      if (result.data) {
        const newTransaction: PendingTransaction = {
          id: `text_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
          amount: result.data.amount || 0,
          date: result.data.date || new Date().toISOString().split('T')[0],
          establishment: result.data.description || "Nova transação",
          category: result.data.category || "Outros",
          confidence: 1.0,
          description: result.data.description || "",
          paymentMethod: result.data.paymentMethod || userPaymentMethods[0]?.name,
          expenseNature: result.data.expenseNature || 'variable',
          type: result.data.type || 'expense'
        };

        setPendingList((prev) => [newTransaction, ...prev]);
        setText("");
        toast({
          title: translate({ en: "Added to queue", pt: "Adicionado à fila" }),
          description: translate({ en: "Review details below.", pt: "Revise os detalhes abaixo." }),
        });
      }
    } catch (error: any) {
      toast({
        title: translate({ en: "Error", pt: "Erro" }),
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const removeFromQueue = (id: string) => {
    setPendingList((prev) => prev.filter((item) => item.id !== id));
  };

  const handleApproveAll = async () => {
    if (pendingList.length === 0) return;
    setIsApproving(true);
    try {
      await onBatchApprove(pendingList);
      setPendingList([]);
      toast({
        title: translate({ en: "Success", pt: "Sucesso" }),
        description: translate({ en: "All transactions saved!", pt: "Todas as transações foram salvas!" }),
      });
    } catch (error: any) {
      toast({ title: translate({ en: "Error", pt: "Erro" }), description: error.message, variant: "destructive" });
    } finally {
      setIsApproving(false);
    }
  };

  const handleApproveSingle = async (item: PendingTransaction) => {
    setIsApproving(true);
    try {
      await onBatchApprove([item]);
      removeFromQueue(item.id);
      toast({
        title: translate({ en: "Transaction saved", pt: "Transação salva" }),
        description: item.establishment
      });
    } catch (error: any) {
      toast({ title: translate({ en: "Error", pt: "Erro" }), description: error.message, variant: "destructive" });
    } finally {
      setIsApproving(false);
    }
  };

  const startEditing = (item: PendingTransaction) => {
    setEditingId(item.id);
    setEditForm({ ...item });
  };

  const saveEdit = () => {
    if (editingId && editForm) {
      setPendingList((prev) =>
        prev.map((item) => (item.id === editingId ? { ...item, ...editForm } as PendingTransaction : item))
      );
      setEditingId(null);
    }
  };

  const getCategoryColor = (category: string) => {
    const colors: Record<string, string> = {
      "Alimentação": "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
      "Transporte": "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
      "Moradia": "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300",
      "Saúde": "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300",
      "Lazer": "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300",
    };
    return colors[category] || "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3">
        <Card className="flex-1 border-primary/20 bg-primary/5 shadow-sm">
          <CardContent className="p-3">
            <div className="flex items-center gap-3">
              <Sparkles className="h-5 w-5 text-primary flex-shrink-0" />
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleExtractText()}
                placeholder={translate({ en: "Type to add: 'Coffee 15'...", pt: "Digite: 'Café 15 hoje'..." })}
                className="w-full bg-transparent border-none focus:ring-0 text-sm placeholder:text-muted-foreground/60"
                disabled={isLoading || disabled}
              />
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 text-primary"
                onClick={handleExtractText}
                disabled={!text.trim() || isLoading || disabled}
              >
                {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              </Button>
            </div>
          </CardContent>
        </Card>

        <Button
          onClick={handleCapture}
          className="h-auto py-3 px-6 shadow-md"
          disabled={isProcessingImage || disabled}
        >
          {isProcessingImage ? (
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          ) : (
            <Camera className="mr-2 h-5 w-5" />
          )}
          {translate({ en: "Process Statement", pt: "Processar Extrato" })}
        </Button>
      </div>

      {pendingList.length > 0 && (
        <Card className="border-accent/40 bg-accent/5 overflow-hidden animate-in fade-in slide-in-from-top-2 duration-300">
          <div className="p-4 border-b flex items-center justify-between bg-accent/10">
            <div className="flex items-center gap-2">
              <div className="bg-accent text-accent-foreground rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold">
                {pendingList.length}
              </div>
              <h3 className="font-semibold text-sm">
                {translate({ en: "Approval Queue", pt: "Fila de Aprovação" })}
              </h3>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setPendingList([])} disabled={isApproving}>
                {translate({ en: "Clear All", pt: "Limpar Tudo" })}
              </Button>
              <Button size="sm" onClick={handleApproveAll} disabled={isApproving}>
                {isApproving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Check className="h-4 w-4 mr-2" />}
                {translate({ en: "Approve All", pt: "Aprovar Todos" })}
              </Button>
            </div>
          </div>
          
          <div className="divide-y max-h-[400px] overflow-y-auto">
            {pendingList.map((item) => (
              <div key={item.id} className="p-4 hover:bg-muted/30 transition-colors">
                {editingId === item.id ? (
                  <div className="space-y-4 animate-in zoom-in-95 duration-200">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Descrição</Label>
                        <Input 
                          value={editForm.establishment} 
                          onChange={e => setEditForm({...editForm, establishment: e.target.value, description: e.target.value})}
                          className="h-8 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Valor</Label>
                        <Input 
                          type="number"
                          value={editForm.amount} 
                          onChange={e => setEditForm({...editForm, amount: parseFloat(e.target.value)})}
                          className="h-8 text-sm"
                        />
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Data</Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="outline" className="w-full h-8 text-xs justify-start px-2">
                              <CalendarIcon className="mr-1 h-3 w-3" />
                              {editForm.date}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0">
                            <Calendar
                              mode="single"
                              selected={editForm.date ? new Date(editForm.date + "T12:00:00") : undefined}
                              onSelect={d => setEditForm({...editForm, date: d?.toISOString().split('T')[0]})}
                              locale={language === 'pt' ? ptBR : undefined}
                            />
                          </PopoverContent>
                        </Popover>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Categoria</Label>
                        <Select value={editForm.category} onValueChange={v => setEditForm({...editForm, category: v})}>
                          <SelectTrigger className="h-8 text-xs px-2">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {userCategories.map(cat => (
                              <SelectItem key={cat.name} value={cat.name}>{language === 'pt' ? cat.label?.pt : cat.label?.en}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Pagamento</Label>
                        <Select value={editForm.paymentMethod} onValueChange={v => setEditForm({...editForm, paymentMethod: v})}>
                          <SelectTrigger className="h-8 text-xs px-2">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {userPaymentMethods.map(pm => (
                              <SelectItem key={pm.name} value={pm.name}>{language === 'pt' ? pm.label?.pt : pm.label?.en}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                        <X className="h-4 w-4 mr-1" /> {translate({ en: "Cancel", pt: "Cancelar" })}
                      </Button>
                      <Button size="sm" onClick={saveEdit}>
                        <Save className="h-4 w-4 mr-1" /> {translate({ en: "Apply", pt: "Aplicar" })}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className="font-bold text-base">{formatCurrency(item.amount)}</span>
                        <span className={cn("text-[10px] px-2 py-0.5 rounded-full font-medium uppercase tracking-wider", getCategoryColor(item.category))}>
                          {item.category}
                        </span>
                        {item.confidence < 0.7 && (
                          <span className="text-[10px] bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full font-bold">
                            ⚠️ BAIXA CONFIANÇA
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-medium truncate text-foreground">{item.establishment}</h4>
                      <div className="flex items-center gap-3 mt-1 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1"><CalendarIcon className="h-3 w-3" /> {new Date(item.date + "T12:00:00").toLocaleDateString(language === 'pt' ? 'pt-BR' : 'en-US')}</span>
                        {item.paymentMethod && <span className="flex items-center gap-1"><CreditCard className="h-3 w-3" /> {item.paymentMethod}</span>}
                      </div>
                    </div>
                    
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => startEditing(item)} disabled={isApproving}>
                        <Edit2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => removeFromQueue(item.id)} disabled={isApproving}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="outline" className="h-8 w-8 text-green-600 border-green-200 bg-green-50 hover:bg-green-100 hover:text-green-700" onClick={() => handleApproveSingle(item)} disabled={isApproving}>
                        <Check className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
