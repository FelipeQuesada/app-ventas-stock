import type { PlanId } from '../constants/plans';

/** Roles dentro de una marca (tenant) */
export type BrandRole = 'owner' | 'admin' | 'employee';

/** Rol de plataforma: gestiona todas las marcas */
export type PlatformRole = 'super_admin';

export type UserRole = BrandRole | PlatformRole;

export type BrandStatus =
  | 'active'
  | 'suspended'
  | 'trial'
  | 'read_only'
  | 'past_due'
  | 'inactive';

/** Estado de cobro recurrente (Mercado Pago / admin). */
export type SubscriptionBillingStatus =
  | 'none'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'paused'
  | 'expired';

export type BusinessType =
  | 'kiosco'
  | 'almacen'
  | 'tienda'
  | 'mayorista'
  | 'otro';

export type SellingStatus = 'yes' | 'starting' | 'no';

export type SalesChannel = 'local' | 'whatsapp' | 'instagram' | 'web' | 'otro';

export interface Brand {
  id: string;
  name: string;
  /** slug URL-friendly único */
  slug: string;
  logoUrl?: string;
  /** Color principal de marca (presupuestos / PDF), hex #RRGGBB */
  primaryColor?: string;
  /** Color secundario de marca (acentos en presupuestos), hex #RRGGBB */
  secondaryColor?: string;
  ownerUid: string;
  planId: PlanId;
  status: BrandStatus;
  /** Código para que empleados se sumen solos */
  inviteCode?: string;
  /** Fin del período pago / legacy */
  planExpiresAt?: Date;
  /** Inicio de la prueba gratuita (servidor) */
  trialStartedAt?: Date;
  /** Vencimiento de la prueba (meses calendario) */
  trialEndsAt?: Date;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
  subscriptionStatus?: SubscriptionBillingStatus;
  /** Preapproval id de Mercado Pago */
  mpPreapprovalId?: string;
  mpPayerEmail?: string;
  /**
   * Clientes con condiciones propias (Advance, a medida, acuerdos previos).
   * No se les aplican precios/restricciones públicas automáticamente.
   */
  billingExempt?: boolean;
  /** Alias de billingExempt para accesos personalizados */
  customAccess?: boolean;
  /** Última actividad operativa del comercio */
  lastActivityAt?: Date;
  inactivityWarnedAt?: Date;
  phone?: string;
  /** WhatsApp de la marca (cierres, tickets, presupuestos) */
  whatsapp?: string;
  email?: string;
  cuit?: string;
  businessType?: BusinessType;
  sellingStatus?: SellingStatus;
  salesChannels?: SalesChannel[];
  /**
   * Medios de pago habilitados (marcas no-Advance, plan Pro+).
   * Si está vacío/undefined se usan todos los estándar.
   */
  paymentMethodIds?: PaymentMethod[];
  /**
   * Lista personalizada de formas de pago (nombre, ícono, alias).
   * Permite agregar o quitar formas de pago a gusto (incluyendo Advance).
   */
  paymentMethods?: BrandPaymentMethod[];
  /** Chat/grupo de Telegram para avisos (plan Pro+) */
  telegramChatId?: string;
  /** Si false, no se envían avisos aunque haya chatId */
  telegramEnabled?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

/** Precio/config editable por superadmin (Firestore platformConfig/plans). */
export interface PlatformPlansConfig {
  currency: 'ARS';
  prices: {
    pro: number;
    enterprise: number;
  };
  /** IDs de preapproval_plan en MP (opcionales) */
  mpPreapprovalPlanIds?: {
    pro?: string;
    enterprise?: string;
  };
  updatedAt?: Date;
  updatedBy?: string;
}

export interface BrandSubscriptionPayment {
  id: string;
  brandId: string;
  planId: PlanId;
  amount: number;
  currency: 'ARS';
  status: 'approved' | 'pending' | 'rejected' | 'cancelled' | 'refunded';
  mpPaymentId?: string;
  mpPreapprovalId?: string;
  externalReference?: string;
  paidAt?: Date;
  createdAt?: Date;
}

export interface BrandPaymentMethod {
  value: PaymentMethod;
  label: string;
  icon?: string;
  alias?: string;
}

export type BuiltinPaymentMethod =
  | 'transferencia_feli'
  | 'transferencia_mateo'
  | 'transferencia_paula'
  | 'efectivo'
  | 'debito'
  | 'credito'
  | 'qr'
  | 'transferencia'
  | 'mercado_pago';

export type PaymentMethod = BuiltinPaymentMethod | (string & {});

/** Sucursal operativa dentro de una marca (mismo plan / misma cuenta). */
export interface Branch {
  id: string;
  brandId: string;
  name: string;
  /** Sucursal por defecto creada automáticamente */
  isDefault?: boolean;
  address?: string;
  phone?: string;
  active?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  role: UserRole;
  /** Marca a la que pertenece. Null solo para super_admin. */
  brandId?: string | null;
  /** Sucursal asignada (empleados). Dueño/admin pueden cambiar la activa en sesión. */
  branchId?: string | null;
  photoUrl?: string;
  /** false = desactivado o pendiente de aprobación */
  active?: boolean;
  /** Empleado se registró con código y espera OK del admin */
  pendingApproval?: boolean;
  createdAt?: Date;
}

export function isBrandAdminRole(role: UserRole | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

export function isSuperAdminRole(role: UserRole | undefined): boolean {
  return role === 'super_admin';
}

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  price: number;
  stock: number;
  /** Stock de cada sucursal. Si falta, `stock` es el de la principal. */
  stockByBranch?: Record<string, number>;
  imageUrl: string;
  createdAt: Date;
  updatedAt: Date;
  /** ID del producto en Tiendanube (para sincronización) */
  tiendanubeId?: number;
  /** ID de la variante por defecto en Tiendanube */
  tiendanubeVariantId?: number;
  /**
   * Oculto en catálogo/ventas (no se borra).
   * Se marca cuando el producto ya no existe en Tiendanube.
   */
  hidden?: boolean;
}

export interface SaleItem {
  productId: string;
  productName: string;
  category: string;
  /** Unidades de stock que descuenta esta línea */
  quantity: number;
  /** Precio unitario ya con el descuento de la línea */
  unitPrice: number;
  subtotal: number;
  isExtra?: boolean;
  /** Identifica la línea cuando el mismo producto va en caja y en unidades */
  lineId?: string;
  wholesaleOfferId?: string;
  /** pack cuenta para el escalón; unit es una unidad suelta del mismo mayorista */
  wholesaleMode?: 'pack' | 'unit';
  /** Cajas o packs, cuando la línea es un múltiplo exacto */
  packQuantity?: number;
  unitsPerPack?: number;
  /** Precio de lista por unidad, antes del descuento de la línea */
  listUnitPrice?: number;
  /** Descuento de esta línea. En mayorista lo define la cantidad de cajas o packs */
  lineDiscountPercent?: number;
}

export interface SaleCustomer {
  name: string;
  email: string;
  phone: string;
  /** CUIT/CUIL — requerido si pide factura */
  cuit?: string;
}

export interface Customer extends SaleCustomer {
  id: string;
  createdAt?: Date;
}

export type DiscountType = 'percent' | 'fixed';

/** Monto cobrado con un método de pago (venta con dos formas de pago) */
export interface SalePaymentSplit {
  method: PaymentMethod;
  amount: number;
  paymentMethodLabel?: string;
}

export interface Sale {
  id: string;
  date: Date;
  items: SaleItem[];
  paymentMethod: PaymentMethod;
  paymentMethodLabel?: string;
  /** Detalle cuando se cobró con dos métodos */
  paymentSplits?: SalePaymentSplit[];
  customer: SaleCustomer;
  subtotal: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  total: number;
  amountPaid?: number;
  change?: number;
  customerCount: number;
  /** Sucursal que registró la venta (si aplica) */
  branchId?: string;
  /** El cliente pidió factura */
  wantsInvoice?: boolean;
  /** Admin ya emitió / gestionó la factura */
  invoiceIssued?: boolean;
  createdBy: string;
  createdByName?: string;
  createdAt: Date;
}

/** Ítem de un presupuesto (no afecta stock) */
export interface PresupuestoItem {
  id: string;
  productId?: string;
  productName: string;
  /** Unidades de stock. En un pack mayorista es cajas × unidades por caja. */
  quantity: number;
  unitPrice: number;
  subtotal: number;
  wholesaleOfferId?: string;
  wholesaleMode?: 'pack' | 'unit';
  packQuantity?: number;
  unitsPerPack?: number;
  listUnitPrice?: number;
  lineDiscountPercent?: number;
}

/** Presupuesto guardado (PDF + historial por cliente) */
export interface Presupuesto {
  id: string;
  date: Date;
  validUntil: Date;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  customer: SaleCustomer;
  /** Id en colección customers cuando se pudo vincular */
  customerId?: string;
  items: PresupuestoItem[];
  notes?: string;
  subtotal: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  total: number;
  createdBy: string;
  createdByName?: string;
  createdAt: Date;
}

export type StockLevel = 'high' | 'low' | 'empty';
