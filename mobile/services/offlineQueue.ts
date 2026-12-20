import AsyncStorage from '@react-native-async-storage/async-storage';
import { CreateSaleInput, createSale } from '@/services/sales';
import { getActiveBrandId } from '@/lib/brandScope';
import { auth } from '@/lib/firebase';

const QUEUE_KEY = '@pending_sales_queue';

type SerializedSale = Omit<CreateSaleInput, 'date'> & { date: string };

type StoredSale = SerializedSale & {
  brandId?: string;
  userId?: string;
};

export type PendingSale = {
  id: string;
  createdAt: string;
  input: CreateSaleInput;
  /** Dates serialized as ISO strings for AsyncStorage */
  inputSerialized: SerializedSale;
  brandId?: string;
  userId?: string;
};

function serializeInput(input: CreateSaleInput): SerializedSale {
  return {
    ...input,
    date: input.date.toISOString(),
  };
}

function deserializeInput(data: SerializedSale): CreateSaleInput {
  return {
    ...data,
    date: new Date(data.date),
  };
}

function salePayload(item: StoredSale): SerializedSale {
  const { brandId: _brandId, userId: _userId, ...sale } = item;
  return sale;
}

export async function getPendingSales(): Promise<PendingSale[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredSale[];
    return parsed.map((item, index) => {
      const sale = salePayload(item);
      return {
        id: `pending-${sale.date}-${index}`,
        createdAt: sale.date,
        inputSerialized: sale,
        input: deserializeInput(sale),
        brandId: item.brandId,
        userId: item.userId,
      };
    });
  } catch {
    return [];
  }
}

async function saveQueue(items: StoredSale[]) {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items));
}

export async function enqueueSale(input: CreateSaleInput): Promise<void> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  const queue: StoredSale[] = raw ? JSON.parse(raw) : [];
  queue.push({
    ...serializeInput(input),
    brandId: getActiveBrandId() ?? undefined,
    userId: auth.currentUser?.uid,
  });
  await saveQueue(queue);
}

export async function getPendingSalesCount(): Promise<number> {
  const brandId = getActiveBrandId();
  const userId = auth.currentUser?.uid;
  if (brandId && userId) await stampLegacyQueue(brandId, userId);
  const pending = await getPendingSales();
  return pending.filter((item) => belongsToCurrentSession(item, brandId, userId)).length;
}

function belongsToCurrentSession(
  item: Pick<PendingSale, 'brandId' | 'userId'>,
  brandId: string | null,
  userId: string | undefined
) {
  if (!brandId || !userId) return false;
  return item.brandId === brandId && item.userId === userId;
}

async function stampLegacyQueue(brandId: string, userId: string) {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return;
  const parsed = JSON.parse(raw) as StoredSale[];
  let changed = false;
  const next = parsed.map((item) => {
    if (item.brandId && item.userId) return item;
    changed = true;
    return { ...item, brandId: item.brandId ?? brandId, userId: item.userId ?? userId };
  });
  if (changed) await saveQueue(next);
}

export async function syncPendingSales(): Promise<{ synced: number; failed: number }> {
  const brandId = getActiveBrandId();
  const userId = auth.currentUser?.uid;
  if (!brandId || !userId) return { synced: 0, failed: 0 };

  await stampLegacyQueue(brandId, userId);
  const pending = await getPendingSales();
  if (pending.length === 0) return { synced: 0, failed: 0 };

  const remaining: StoredSale[] = [];
  let synced = 0;
  let failed = 0;

  for (const item of pending) {
    const stored: StoredSale = {
      ...item.inputSerialized,
      brandId: item.brandId,
      userId: item.userId,
    };
    if (!belongsToCurrentSession(item, brandId, userId)) {
      remaining.push(stored);
      continue;
    }
    try {
      await createSale(item.input, { skipOfflineQueue: true });
      synced += 1;
    } catch {
      remaining.push(stored);
      failed += 1;
    }
  }

  await saveQueue(remaining);
  return { synced, failed };
}

export function isLikelyNetworkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  const code = (error as { code?: string })?.code ?? '';
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    message.includes('network') ||
    message.includes('offline') ||
    message.includes('failed to fetch') ||
    message.includes('network request failed')
  );
}
