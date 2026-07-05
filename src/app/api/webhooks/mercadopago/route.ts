
import { NextRequest, NextResponse } from 'next/server';
import { MercadoPagoConfig, PreApproval } from 'mercadopago';
import { adminApp } from '@/lib/firebase-admin';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import { parseISO, isValid } from 'date-fns';

// Simple in-memory queue for demonstration purposes.
// In a production environment, you should use a more robust queueing system
// like Google Cloud Tasks, RabbitMQ, or another dedicated service.
const webhookQueue: any[] = [];
let isProcessing = false;

async function updateUserSubscription(userId: string, preapprovalId: string, status: string, nextPaymentDateStr?: string | null) {
    console.log(`[QUEUE_PROCESS_ACTION] Iniciando atualização de assinatura para user: ${userId}, preapprovalId: ${preapprovalId}`);

    if (!adminApp) {
        throw new Error("CRITICAL: Firebase Admin SDK não inicializado. Não é possível atualizar a assinatura.");
    }

    try {
        const db = getFirestore(adminApp);
        const userDocRef = db.collection('users').doc(userId);

        const docSnap = await userDocRef.get();
        if (docSnap.exists() && docSnap.data()?.lastWebhookId === preapprovalId) {
            console.log(`[QUEUE_PROCESS_IDEMPOTENCY] Evento com preapprovalId ${preapprovalId} já processado. Ignorando.`);
            return;
        }

        let subscriptionEndDate = new Date();
        subscriptionEndDate.setMonth(subscriptionEndDate.getMonth() + 1);

        if (nextPaymentDateStr) {
            const parsedDate = parseISO(nextPaymentDateStr.replace(' ', 'T'));
            if (isValid(parsedDate)) {
                subscriptionEndDate = parsedDate;
                console.log(`[QUEUE_PROCESS_DATE_PARSE] Data de próximo pagamento '${nextPaymentDateStr}' parseada para: ${subscriptionEndDate.toISOString()}`);
            } else {
                 console.warn(`[QUEUE_PROCESS_WARN] Não foi possível parsear a data '${nextPaymentDateStr}'. Usando data padrão (1 mês).`);
            }
        }

        const subscriptionData = {
            subscriptionStatus: 'active' as const,
            subscriptionId: preapprovalId,
            subscriptionEndDate: Timestamp.fromDate(subscriptionEndDate),
            subscriptionProvider: 'MercadoPago',
            lastWebhookTimestamp: Timestamp.now(),
            lastKnownStatus: status,
            lastWebhookId: preapprovalId, // For idempotency control
        };

        console.log(`[QUEUE_PROCESS_FIRESTORE] Tentando escrever no Firestore para user: ${userId} com dados:`, JSON.stringify(subscriptionData));
        await userDocRef.set({ ...subscriptionData }, { merge: true });
        console.log(`[QUEUE_PROCESS_SUCCESS] Firestore atualizado para user ${userId}. Assinatura está ativa.`);

    } catch (dbError) {
        console.error(`[QUEUE_PROCESS_FIRESTORE_ERROR] Falha ao escrever no Firestore para user ${userId}.`, dbError);
        throw dbError;
    }
}

async function processWebhook(webhookBody: any) {
    console.log("----- [QUEUE_PROCESS_START] Processando item da fila -----");
    const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
    if (!accessToken) {
        console.error("CRITICAL_SERVER_ERROR: MERCADOPAGO_ACCESS_TOKEN não está definido no ambiente.");
        throw new Error("Configuração de pagamento do servidor está ausente.");
    }

    if (!adminApp) {
        console.error("CRITICAL_SERVER_ERROR: Firebase Admin SDK não foi inicializado.");
        throw new Error("Configuração de banco de dados do servidor está ausente.");
    }

    const client = new MercadoPagoConfig({ accessToken });
    const preapprovalClient = new PreApproval(client);

    const topic = webhookBody.topic || webhookBody.type;
    const dataId = webhookBody.data?.id;

    if (webhookBody.id && String(webhookBody.id) === "123456") {
      console.log("[QUEUE_PROCESS_INFO] Notificação de teste recebida e confirmada. Ignorando.");
      return;
    }

    if (!topic || !dataId) {
      console.log("[QUEUE_PROCESS_IGNORE] Tópico/tipo do evento ou ID dos dados ausente. Ignorando.", { topic, dataId });
      return;
    }

    if (topic === 'preapproval' || topic === 'subscription_preapproval') {
        console.log(`[QUEUE_PROCESS_PROCESS] Lidando com evento 'preapproval' para ID: ${dataId}`);
        let subscriptionDetails;

        try {
            console.log(`[QUEUE_PROCESS_API_CALL] Buscando detalhes para o preapproval ID: ${dataId}...`);
            subscriptionDetails = await preapprovalClient.get({ id: dataId });
            console.log("[QUEUE_PROCESS_API_SUCCESS] Detalhes completos do Preapproval:", JSON.stringify(subscriptionDetails, null, 2));
        } catch (apiError: any) {
            console.error(`[QUEUE_PROCESS_API_ERROR] Falha ao buscar detalhes para o preapproval ID: ${dataId}.`, apiError.message);
            // In a real queue system, you might want to retry this.
            // For now, we'll just log the error and move on.
            return;
        }

        const userId = subscriptionDetails?.external_reference;
        const finalStatus = subscriptionDetails?.status;
        const preapprovalId = subscriptionDetails?.id;
        const nextPaymentDate = subscriptionDetails?.next_payment_date;

        if (!userId) {
            console.log(`[QUEUE_PROCESS_IGNORE] UserID (external_reference) ausente nos detalhes da assinatura para o preapproval ID ${preapprovalId}. Nenhuma ação tomada.`);
            return;
        }

        if (finalStatus === 'authorized') {
            console.log(`[QUEUE_PROCESS_DATA_POINTS] Status: ${finalStatus}, UserID da external_reference: ${userId}, PreapprovalID: ${preapprovalId}`);
            await updateUserSubscription(userId, preapprovalId, finalStatus, nextPaymentDate);
        } else {
            console.log(`[QUEUE_PROCESS_IGNORE] Status da assinatura é '${finalStatus}'. Nenhuma ação de ativação necessária.`);
        }
    } else {
        console.log(`[QUEUE_PROCESS_IGNORE] Tipo de evento não manipulado: '${topic}'. Nenhuma ação tomada.`);
    }

    console.log("----- [QUEUE_PROCESS_END] Processado com sucesso. -----");
}

async function processQueue() {
    if (isProcessing) {
        return;
    }

    isProcessing = true;

    while (webhookQueue.length > 0) {
        const webhookBody = webhookQueue.shift();
        try {
            await processWebhook(webhookBody);
        } catch (error) {
            console.error("[QUEUE_FATAL_ERROR] Erro não tratado durante o processamento da fila:", error);
            // In a real queue system, you might want to re-queue the item or move it to a dead-letter queue.
        }
    }

    isProcessing = false;
}

export async function POST(request: NextRequest) {
  console.log("----- [WEBHOOK_RECEIVED] Novo Webhook do Mercado Pago Recebido -----");
  try {
    const body = await request.json();
    console.log("[WEBHOOK_INFO] Corpo do Webhook Recebido:", JSON.stringify(body, null, 2));

    // Add the webhook to the queue
    webhookQueue.push(body);

    // Process the queue asynchronously
    processQueue();

    // Immediately respond to Mercado Pago to acknowledge receipt
    return NextResponse.json({ success: true, message: "Webhook recebido e enfileirado." }, { status: 200 });

  } catch (error: any) {
    console.error("[WEBHOOK_RECEIVE_ERROR] Erro ao receber ou enfileirar o webhook:", error);
    return NextResponse.json({ success: false, message: "Erro interno do servidor ao receber o webhook." }, { status: 500 });
  }
}
