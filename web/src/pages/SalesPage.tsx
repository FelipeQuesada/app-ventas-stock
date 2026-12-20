import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Search, ShoppingCart, Landmark, Banknote, CreditCard, QrCode } from 'lucide-react';
import type { DiscountType, PaymentMethod, Product, SaleItem, SaleTicketData } from '@advance-coat/shared';
import {
  formatCurrency,
  calculateDiscount,
  calculateSaleTotal,
  calculateChange,
  createExtraItem,
  getPaymentMethodLabel,
  getPaymentMethodAlias,
  getPaymentMethodsForBrand,
  buildSalePaymentData,
  isInvoiceEligibleMethod,
  getUniqueProductCategories,
  isAdvanceBrand,
  MAYORISTA_CATEGORY,
  WHOLESALE_OFFERS,
  lineKey,
  mergeWholesaleLines,
  wholesalePackCount,
  buildSaleDateFromPicker,
  toLocalDateInputValue,
  isValidCuitCuil,
  limitCuitInput,
  normalizeCuitDigits,
} from '@advance-coat/shared';
import { getProducts } from '../services/products';
import { HScroll } from '../components/HScroll';
import { createSale, updateSale, getSale } from '../services/sales';
import { useBrand } from '../context/BrandContext';
import { useBrandSellers } from '../hooks/useBrandSellers';
import {
  deleteSaleDraft,
  getSaleDraft,
  listSaleDrafts,
  saveSaleDraft,
  type SaleDraft,
} from '../services/saleDrafts';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { SaleTicketModal } from '../components/SaleTicketModal';
import { WholesaleSection } from '../components/WholesaleSection';

const PAYMENT_ICONS: Record<string, typeof Landmark> = {
  'account-balance': Landmark,
  payments: Banknote,
  'credit-card': CreditCard,
  'qr-code': QrCode,
};

/** Input numérico que permite borrar y escribir sin forzar valor al instante. */
function DraftNumberInput({
  value,
  min = 0,
  step,
  onCommit,
}: {
  value: number;
  min?: number;
  step?: string;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  function commit() {
    const n = Number(draft.replace(',', '.'));
    if (!Number.isFinite(n) || n < min) {
      setDraft(String(value));
      return;
    }
    onCommit(n);
    setDraft(String(n));
  }

  return (
    <input
      type="number"
      min={min}
      step={step}
      value={draft}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') return;
        const n = Number(raw.replace(',', '.'));
        if (Number.isFinite(n) && n >= min) onCommit(n);
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function SalesPage() {
  const { user } = useAuth();
  const { brand, limits } = useBrand();
  const { sellers } = useBrandSellers();
  const cart = useCart();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editId = params.get('edit');
  const draftId = params.get('draft');
  const isAdvance = isAdvanceBrand(brand?.id);

  const paymentMethods = useMemo(
    () =>
      getPaymentMethodsForBrand({
        brandId: brand?.id,
        planId: brand?.planId,
        enabledMethodIds: brand?.paymentMethodIds,
        customMethods: brand?.paymentMethods,
      }),
    [brand?.id, brand?.planId, brand?.paymentMethodIds, brand?.paymentMethods]
  );
  const canDualPayment = limits.multiPayment && paymentMethods.length > 1;

  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [saleDate, setSaleDate] = useState(() => toLocalDateInputValue());
  const [originalSaleDate, setOriginalSaleDate] = useState<Date | null>(null);
  const [seller, setSeller] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerCuit, setCustomerCuit] = useState('');
  const [paymentMode, setPaymentMode] = useState<'single' | 'dual'>('single');
  const [selectedPayments, setSelectedPayments] = useState<PaymentMethod[]>([]);
  const [splitAmounts, setSplitAmounts] = useState<Partial<Record<PaymentMethod, string>>>({});
  const [wantsInvoice, setWantsInvoice] = useState(false);
  const [discountType, setDiscountType] = useState<DiscountType | null>(null);
  const [discountValue, setDiscountValue] = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [extraDesc, setExtraDesc] = useState('');
  const [extraQty, setExtraQty] = useState('1');
  const [extraPrice, setExtraPrice] = useState('');
  const [showExtraForm, setShowExtraForm] = useState(false);
  const [previousItems, setPreviousItems] = useState<SaleItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [drafts, setDrafts] = useState<SaleDraft[]>([]);
  const [showDrafts, setShowDrafts] = useState(false);
  const [ticketSale, setTicketSale] = useState<SaleTicketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const loadedSaleKey = useRef<string | null>(null);

  useEffect(() => {
    if (!isAdvance && category === MAYORISTA_CATEGORY) {
      setCategory(null);
    }
  }, [isAdvance, category]);

  useEffect(() => {
    if (selectedPayments.length > 0 || paymentMethods.length === 0) return;
    const preferred =
      paymentMethods.find((pm) => pm.value === 'efectivo')?.value ?? paymentMethods[0].value;
    setSelectedPayments([preferred]);
  }, [paymentMethods, selectedPayments.length]);

  useEffect(() => {
    if (!canDualPayment && paymentMode === 'dual') {
      setPaymentMode('single');
      setSplitAmounts({});
    }
  }, [canDualPayment, paymentMode]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await getProducts();
        if (!cancelled) setProducts(list);

        if (editId) {
          const sale = await getSale(editId);
          if (sale && !cancelled) {
            applyLoadedSale(sale, true);
            loadedSaleKey.current = editId;
          }
        } else if (draftId) {
          const draft = await getSaleDraft(draftId);
          if (!draft && !cancelled) {
            setError('No encontré ese borrador');
          } else if (draft && !cancelled) {
            applyLoadedSale(draft, false);
            loadedSaleKey.current = draftId;
          }
        } else if (!cancelled) {
          if (loadedSaleKey.current) clearNewSaleForm();
          else cart.clear();
          loadedSaleKey.current = null;
        }

        try {
          const pending = await listSaleDrafts();
          if (!cancelled) setDrafts(pending);
        } catch {
          if (!cancelled) setDrafts([]);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudieron cargar los productos');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per edit or draft
  }, [editId, draftId]);

  function applyLoadedSale(
    sale: {
      items: SaleItem[];
      createdByName?: string;
      date?: Date;
      customer?: { name?: string; phone?: string; email?: string; cuit?: string };
      paymentMethod: PaymentMethod;
      paymentSplits?: { method: PaymentMethod; amount: number }[];
      wantsInvoice?: boolean;
      discountType?: DiscountType | null;
      discountValue?: number;
      amountPaid?: number;
    },
    trackPreviousItems: boolean
  ) {
    cart.setItems(sale.items);
    setPreviousItems(trackPreviousItems ? sale.items : []);
    setSeller(sale.createdByName || '');
    if (sale.date) {
      setSaleDate(toLocalDateInputValue(sale.date));
      setOriginalSaleDate(sale.date);
    }
    setCustomerName(sale.customer?.name ?? '');
    setCustomerPhone(sale.customer?.phone ?? '');
    setCustomerEmail(sale.customer?.email ?? '');
    setCustomerCuit(sale.customer?.cuit ?? '');
    if (sale.paymentSplits && sale.paymentSplits.length === 2) {
      setPaymentMode('dual');
      setSelectedPayments(sale.paymentSplits.map((split) => split.method));
      setSplitAmounts(
        Object.fromEntries(sale.paymentSplits.map((split) => [split.method, String(split.amount)])) as Partial<
          Record<PaymentMethod, string>
        >
      );
    } else {
      setPaymentMode('single');
      setSelectedPayments([sale.paymentMethod]);
      setSplitAmounts({});
    }
    setWantsInvoice(sale.wantsInvoice === true);
    setDiscountType(sale.discountType ?? null);
    setDiscountValue(sale.discountValue != null ? String(sale.discountValue) : '');
    setAmountPaid(sale.amountPaid != null ? String(sale.amountPaid) : '');
  }

  function clearNewSaleForm() {
    cart.clear();
    setSeller('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setCustomerCuit('');
    setPaymentMode('single');
    setSelectedPayments(['efectivo']);
    setSplitAmounts({});
    setWantsInvoice(false);
    setDiscountType(null);
    setDiscountValue('');
    setAmountPaid('');
    setSaleDate(toLocalDateInputValue());
    setOriginalSaleDate(null);
  }

  const searchTerm = search.toLowerCase().trim();
  const categories = useMemo(() => getUniqueProductCategories(products), [products]);
  const showBrowseResults = searchTerm.length > 0 || category !== null;

  const filteredProducts = useMemo(() => {
    if (!showBrowseResults) return [];
    return products
      .filter((p) => {
        if (p.hidden) return false;
        if (category && p.category !== category) return false;
        if (!searchTerm) return true;
        return (
          p.name.toLowerCase().includes(searchTerm) ||
          p.category.toLowerCase().includes(searchTerm)
        );
      })
      .slice(0, 15);
  }, [products, searchTerm, category, showBrowseResults]);

  const subtotal = cart.items.reduce((sum, item) => sum + item.subtotal, 0);
  const discountAmount = calculateDiscount(
    subtotal,
    discountType,
    Number(discountValue) || 0
  );
  const total = calculateSaleTotal(subtotal, discountAmount);
  const hasEfectivo = selectedPayments.includes('efectivo');
  const cashDue =
    paymentMode === 'dual'
      ? Number(splitAmounts.efectivo) || 0
      : hasEfectivo
        ? total
        : 0;
  const paid = Number(amountPaid) || 0;
  const change = cashDue > 0 ? calculateChange(paid, cashDue) : 0;
  const canAskInvoice =
    paymentMode === 'single' && selectedPayments.some((method) => isInvoiceEligibleMethod(method));
  const splitTotal =
    paymentMode === 'dual'
      ? selectedPayments.reduce((sum, method) => sum + (Number(splitAmounts[method]) || 0), 0)
      : 0;
  const splitRemaining = total - splitTotal;

  function addExtra() {
    if (!extraDesc.trim() || !extraPrice) return;
    const qty = Math.max(1, Number(extraQty) || 1);
    const item = createExtraItem(extraDesc, qty, Number(extraPrice) || 0);
    cart.setItems([...cart.items, item]);
    setExtraDesc('');
    setExtraQty('1');
    setExtraPrice('');
    setShowExtraForm(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!seller) {
      setError('Elegí quién vende');
      return;
    }
    if (cart.items.length === 0) {
      setError('Agregá al menos un producto');
      return;
    }
    if (!user) {
      setError('Sesión inválida');
      return;
    }
    if (canAskInvoice && wantsInvoice) {
      if (!customerPhone.trim() || !customerName.trim() || !customerEmail.trim() || !customerCuit.trim()) {
        setError('Para factura completá teléfono, nombre, email y CUIT');
        return;
      }
      if (!isValidCuitCuil(customerCuit)) {
        setError('El CUIT / CUIL debe tener exactamente 11 números');
        return;
      }
    }
    if (selectedPayments.length === 0) {
      setError('Seleccioná una forma de pago');
      return;
    }
    if (paymentMode === 'dual') {
      if (selectedPayments.length !== 2) {
        setError('Elegí dos métodos de pago distintos');
        return;
      }
      if (Math.abs(splitTotal - total) > 0.01) {
        setError('La suma de los montos debe coincidir con el total de la venta');
        return;
      }
    }
    if (hasEfectivo && cashDue > 0 && paid < cashDue) {
      setError('El monto pagado en efectivo debe ser mayor o igual a la parte en efectivo');
      return;
    }

    setSaving(true);
    try {
      const input = buildSaleInput(user.uid);

      const ticket: SaleTicketData = {
        date: input.date,
        items: input.items,
        subtotal: input.subtotal,
        discountAmount: input.discountAmount,
        total: input.total,
        paymentMethod: input.paymentMethod,
        paymentMethodLabel: input.paymentMethodLabel,
        paymentSplits: input.paymentSplits,
        customer: input.customer,
        amountPaid: input.amountPaid,
        change: input.change,
        createdByName: input.createdByName,
        brandName: brand?.name,
        brandId: brand?.id ?? null,
      };

      if (editId) {
        await updateSale(editId, input, previousItems);
      } else {
        await createSale(input);
        if (draftId) {
          try {
            await deleteSaleDraft(draftId);
          } catch {
            // La venta ya quedó registrada.
          }
        }
      }
      cart.clear();
      setTicketSale(ticket);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la venta');
    } finally {
      setSaving(false);
    }
  }

  function buildSaleInput(uid: string) {
    const amounts =
      paymentMode === 'dual'
        ? selectedPayments.map((method) => Number(splitAmounts[method]) || 0)
        : undefined;
    const payment =
      selectedPayments.length > 0
        ? buildSalePaymentData(selectedPayments, amounts, total, paymentMethods)
        : {
            paymentMethod: (paymentMethods[0]?.value ?? 'efectivo') as PaymentMethod,
            paymentMethodLabel: getPaymentMethodLabel(
              paymentMethods[0]?.value ?? 'efectivo',
              undefined,
              paymentMethods
            ),
          };
    return {
      date: buildSaleDateFromPicker(saleDate, {
        useCurrentTime: !editId,
        preserveTimeFrom: editId ? (originalSaleDate ?? undefined) : undefined,
      }),
      items: cart.items,
      paymentMethod: payment.paymentMethod,
      paymentMethodLabel: payment.paymentMethodLabel,
      paymentSplits: payment.paymentSplits,
      customer: {
        name: customerName,
        email: customerEmail,
        phone: customerPhone,
        cuit: wantsInvoice ? normalizeCuitDigits(customerCuit) : customerCuit.trim() || '',
      },
      subtotal,
      discountType: discountType ?? undefined,
      discountValue: Number(discountValue) || 0,
      discountAmount,
      total,
      amountPaid: hasEfectivo && cashDue > 0 ? paid || undefined : undefined,
      change: hasEfectivo && cashDue > 0 ? change : undefined,
      createdBy: uid,
      createdByName: seller,
      wantsInvoice: canAskInvoice && wantsInvoice,
    };
  }

  async function handleSaveDraft() {
    setError('');
    setNotice('');
    if (cart.items.length === 0) {
      setError('Agregá al menos un producto');
      return;
    }
    if (!user) {
      setError('Sesión inválida');
      return;
    }
    setSavingDraft(true);
    try {
      await saveSaleDraft(draftId, buildSaleInput(user.uid));
      setDrafts(await listSaleDrafts());
      if (draftId) {
        setNotice('Borrador actualizado');
      } else {
        clearNewSaleForm();
        setShowDrafts(true);
        setNotice('Borrador guardado. Queda en la lista para cerrarlo cuando el cliente pase.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el borrador');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleDiscardDraft(id: string) {
    if (!window.confirm('¿Quitar este borrador?')) return;
    await deleteSaleDraft(id);
    setDrafts((current) => current.filter((draft) => draft.id !== id));
    if (draftId === id) navigate('/sales');
  }

  if (loading) return <div className="loading-screen">Cargando…</div>;

  const submitLabel = saving
    ? 'Guardando…'
    : editId
      ? 'Guardar cambios'
      : 'Registrar venta';

  const selectedAliases = selectedPayments
    .map((method) => ({ method, alias: getPaymentMethodAlias(method, paymentMethods) }))
    .filter((entry) => entry.alias);

  return (
    <form className="sale-form sale-form-app" onSubmit={handleSubmit}>
      {error && <p className="error-text">{error}</p>}
      {notice && <p className="success-text">{notice}</p>}

      {!editId && (
        <button
          type="button"
          className="btn btn-ghost sale-draft-btn sale-draft-toggle"
          onClick={() => setShowDrafts((open) => !open)}
        >
          {showDrafts ? 'Ocultar borradores' : `Ver borradores (${drafts.length})`}
        </button>
      )}

      {!editId && showDrafts && (
        <div className="sale-drafts">
          {drafts.length === 0 ? (
            <p className="muted sale-empty-hint">No hay borradores</p>
          ) : (
            drafts.map((draft) => {
            const names = draft.items.map((item) => item.productName);
            const preview = names.slice(0, 2).join(', ');
            const extra = names.length > 2 ? ` +${names.length - 2}` : '';
            return (
              <div className="sale-draft-card" key={draft.id}>
                <div className="sale-draft-card-body">
                  <strong>{draft.customer.name || draft.customer.phone || 'Sin cliente'}</strong>
                  <span className="muted">
                    {preview}
                    {extra}
                  </span>
                </div>
                <strong>{formatCurrency(draft.total)}</strong>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => navigate(`/sales?draft=${draft.id}`)}
                >
                  Continuar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void handleDiscardDraft(draft.id)}
                >
                  Quitar
                </button>
              </div>
            );
            })
          )}
        </div>
      )}

      {draftId ? (
        <p className="caja-hint">Borrador listo. Cuando pase el cliente, registrá la venta.</p>
      ) : null}

      <div className="sale-desktop-grid">
      <div className="sale-desktop-left">
      <section className="sale-desktop-panel sale-desktop-info">
      <div className="sale-meta-row">
      <div className="field">
        <label>Fecha</label>
        <input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
      </div>

      <div className="field">
        <label>Vendedor</label>
        <select value={seller} onChange={(e) => setSeller(e.target.value)}>
          <option value="">Elegí quién vende</option>
          {sellers.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {sellers.length === 0 ? (
          <p className="caja-hint">No hay usuarios activos. Sumá empleados desde Usuarios o con el código de marca.</p>
        ) : null}
      </div>
      </div>

      <h4 className="sale-section-title">Datos del cliente</h4>
      <div className="sale-customer-row">
      <div className="field">
        <label>{wantsInvoice ? 'Teléfono *' : 'Teléfono (identificador)'}</label>
        <input
          value={customerPhone}
          onChange={(e) => setCustomerPhone(e.target.value)}
          placeholder="11 2345 6789"
          inputMode="tel"
        />
      </div>
      <div className="field">
        <label>{wantsInvoice ? 'Nombre y apellido *' : 'Nombre y apellido'}</label>
        <input
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="Se completa si ya compró"
        />
      </div>
      <div className="field">
        <label>{wantsInvoice ? 'Email *' : 'Email (opcional)'}</label>
        <input
          type="email"
          value={customerEmail}
          onChange={(e) => setCustomerEmail(e.target.value)}
          placeholder="cliente@email.com"
        />
      </div>
      </div>
      </section>

      <section className="sale-desktop-panel sale-desktop-catalog">
      <h4 className="sale-section-title">Productos</h4>
      <div className="sale-search">
        <Search size={16} className="sale-search-icon" />
        <input
          className="search-input"
          placeholder="Buscar producto..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {(categories.length > 0 || isAdvance) && (
        <HScroll className="sale-category-chips">
          <button
            type="button"
            className={`chip ${category === null ? 'active' : ''}`}
            onClick={() => setCategory(null)}
          >
            Todas
          </button>
          {isAdvance ? (
            <button
              type="button"
              className={`chip ${category === MAYORISTA_CATEGORY ? 'active' : ''}`}
              onClick={() => setCategory(category === MAYORISTA_CATEGORY ? null : MAYORISTA_CATEGORY)}
            >
              Mayorista
            </button>
          ) : null}
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              className={`chip ${category === c ? 'active' : ''}`}
              onClick={() => setCategory(category === c ? null : c)}
            >
              {c}
            </button>
          ))}
        </HScroll>
      )}

      {isAdvance && category === MAYORISTA_CATEGORY && (
        <WholesaleSection
          products={products}
          onAdd={(lines) => cart.setItems(mergeWholesaleLines(cart.items, lines))}
        />
      )}

      {showBrowseResults && category !== MAYORISTA_CATEGORY && (
        <div className="product-pick-list product-pick-list-open">
          {filteredProducts.length === 0 ? (
            <p className="muted sale-empty-hint">No hay productos con esa búsqueda</p>
          ) : (
            filteredProducts.map((p) => (
              <button
                key={p.id}
                type="button"
                className="product-pick-row"
                onClick={() => {
                  cart.addProduct(p);
                  setSearch('');
                  setCategory(null);
                }}
              >
                <div className="product-pick-info">
                  <strong>{p.name}</strong>
                  <span className="muted">
                    {formatCurrency(p.price)} · Stock {p.stock}
                    {p.stock <= 0 ? ' (sin stock cargado)' : ''}
                  </span>
                </div>
                <span className="product-pick-add" aria-hidden>
                  <Plus size={18} />
                </span>
              </button>
            ))
          )}
        </div>
      )}

      <button
        type="button"
        className="sale-extra-toggle"
        onClick={() => setShowExtraForm((prev) => !prev)}
      >
        <Plus size={18} />
        Agregar extra
      </button>

      {showExtraForm && (
        <div className="sale-extra-panel">
          <h4 className="sale-section-title" style={{ marginTop: 0 }}>
            Extra personalizado
          </h4>
          <div className="field">
            <label>Descripción</label>
            <input
              value={extraDesc}
              onChange={(e) => setExtraDesc(e.target.value)}
              placeholder="Ej: Instalación, flete…"
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Cantidad</label>
              <input
                type="number"
                min="1"
                value={extraQty}
                onChange={(e) => setExtraQty(e.target.value)}
                placeholder="1"
              />
            </div>
            <div className="field">
              <label>Precio c/u</label>
              <input
                type="number"
                min="0"
                value={extraPrice}
                onChange={(e) => setExtraPrice(e.target.value)}
                placeholder="0"
              />
            </div>
          </div>
          <div className="sale-extra-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setShowExtraForm(false);
                setExtraDesc('');
                setExtraQty('1');
                setExtraPrice('');
              }}
            >
              Cancelar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={addExtra}>
              Agregar
            </button>
          </div>
        </div>
      )}
      </section>
      </div>

      <aside className="sale-desktop-panel sale-desktop-checkout">
      <h4 className="sale-section-title">
        Productos seleccionados ({cart.items.length})
      </h4>

      {cart.items.length === 0 ? (
        <div className="sale-empty-cart">
          <ShoppingCart size={36} strokeWidth={1.5} />
          <p>Sin productos</p>
          <span className="muted">Buscá productos o agregá un extra</span>
        </div>
      ) : (
        <div className="sale-selected-list">
          {cart.items.map((item) => {
            const key = lineKey(item);
            const offer = WHOLESALE_OFFERS.find((entry) => entry.id === item.wholesaleOfferId);
            const asPacks = item.wholesaleMode === 'pack' && item.packQuantity != null;
            const packCount = offer ? wholesalePackCount(cart.items, offer.id) : 0;
            return (
            <div className="cart-item" key={key}>
              <div className="cart-item-body">
                <strong>{item.productName}</strong>
                <div className="cart-item-fields">
                  <label className="cart-field">
                    <span>{asPacks ? (offer?.unitLabel === 'pack' ? 'Packs' : 'Cajas') : 'Cantidad'}</span>
                    <DraftNumberInput
                      value={asPacks ? item.packQuantity ?? 1 : item.quantity}
                      min={1}
                      onCommit={(n) => cart.updateQuantity(key, n)}
                    />
                  </label>
                  {!item.wholesaleOfferId && (
                    <label className="cart-field">
                      <span>Precio c/u</span>
                      <DraftNumberInput
                        value={item.unitPrice}
                        min={0}
                        step="1"
                        onCommit={(n) => cart.updateUnitPrice(key, n)}
                      />
                    </label>
                  )}
                  {!item.wholesaleOfferId && !item.isExtra && (
                    <label className="cart-field">
                      <span>Desc. línea %</span>
                      <DraftNumberInput
                        value={item.lineDiscountPercent ?? 0}
                        min={0}
                        onCommit={(n) => cart.updateLineDiscount(key, n)}
                      />
                    </label>
                  )}
                  <label className="cart-field">
                    <span>Total línea</span>
                    <DraftNumberInput
                      value={item.subtotal}
                      min={0}
                      step="1"
                      onCommit={(n) => cart.updateSubtotal(key, n)}
                    />
                  </label>
                </div>
                <div className="muted cart-item-hint">
                  {item.wholesaleOfferId
                    ? `${item.lineDiscountPercent ?? 0}% por ${packCount} ${offer?.unitLabel ?? 'caja'}${packCount === 1 ? '' : 's'} · ${formatCurrency(item.unitPrice)} c/u · ${item.quantity} un.`
                    : `${formatCurrency(item.unitPrice)} c/u · ${item.quantity} un.`}
                  {' = '}
                  {formatCurrency(item.subtotal)}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-icon btn-sm"
                onClick={() => cart.removeItem(key)}
                aria-label="Quitar del carrito"
              >
                <Trash2 size={14} color="#EF4444" />
              </button>
            </div>
            );
          })}
        </div>
      )}

      <h4 className="sale-section-title">Descuento de toda la compra</h4>
      <div className="chip-group">
        <button
          type="button"
          className={`chip ${discountType === 'percent' ? 'active' : ''}`}
          onClick={() => setDiscountType(discountType === 'percent' ? null : 'percent')}
        >
          Porcentaje %
        </button>
        <button
          type="button"
          className={`chip ${discountType === 'fixed' ? 'active' : ''}`}
          onClick={() => setDiscountType(discountType === 'fixed' ? null : 'fixed')}
        >
          Monto fijo $
        </button>
      </div>
      {discountType && (
        <div className="field">
          <label>{discountType === 'percent' ? 'Descuento (%)' : 'Descuento ($)'}</label>
          <input
            type="number"
            min="0"
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            placeholder="0"
          />
        </div>
      )}

      <h4 className="sale-section-title">Forma de pago</h4>
      {canDualPayment ? (
      <div className="payment-mode-row">
        <button
          type="button"
          className={`payment-mode-chip ${paymentMode === 'single' ? 'active' : ''}`}
          onClick={() => {
            setPaymentMode('single');
            if (selectedPayments.length > 1) {
              setSelectedPayments([selectedPayments[0]]);
            }
            setSplitAmounts({});
          }}
        >
          Un método
        </button>
        <button
          type="button"
          className={`payment-mode-chip ${paymentMode === 'dual' ? 'active' : ''}`}
          onClick={() => {
            setPaymentMode('dual');
            setWantsInvoice(false);
          }}
        >
          Dos métodos
        </button>
      </div>
      ) : null}
      <div className="payment-grid">
        {paymentMethods.map((pm) => {
          const Icon = PAYMENT_ICONS[pm.icon] ?? Banknote;
          const isSelected = selectedPayments.includes(pm.value);
          const disabled = paymentMode === 'dual' && !isSelected && selectedPayments.length >= 2;
          return (
            <button
              key={pm.value}
              type="button"
              className={`payment-option ${isSelected ? 'active' : ''} ${disabled ? 'disabled' : ''}`}
              disabled={disabled}
              onClick={() => {
                if (paymentMode === 'single') {
                  setSelectedPayments([pm.value]);
                  if (!isInvoiceEligibleMethod(pm.value)) setWantsInvoice(false);
                  if (pm.value !== 'efectivo') setAmountPaid('');
                  return;
                }

                if (isSelected) {
                  const next = selectedPayments.filter((method) => method !== pm.value);
                  setSelectedPayments(next);
                  if (!next.includes('efectivo')) setAmountPaid('');
                  if (!next.some((method) => isInvoiceEligibleMethod(method))) {
                    setWantsInvoice(false);
                  }
                  setSplitAmounts((current) =>
                    Object.fromEntries(
                      next.map((method) => [method, current[method] ?? ''])
                    ) as Partial<Record<PaymentMethod, string>>
                  );
                  return;
                }

                if (selectedPayments.length >= 2) return;
                const next = [...selectedPayments, pm.value];
                setSelectedPayments(next);
                setSplitAmounts((current) =>
                  Object.fromEntries(
                    next.map((method) => [method, current[method] ?? ''])
                  ) as Partial<Record<PaymentMethod, string>>
                );
              }}
            >
              <Icon size={18} strokeWidth={2} />
              <span>{pm.label}</span>
            </button>
          );
        })}
      </div>
      {paymentMode === 'dual' ? (
        <p className="caja-hint">
          Elegí dos métodos distintos e ingresá cuánto se cobró con cada uno.
        </p>
      ) : null}
      {paymentMode === 'dual' && selectedPayments.length === 2
        ? selectedPayments.map((method) => {
            const label = paymentMethods.find((pm) => pm.value === method)?.label ?? getPaymentMethodLabel(method);
            if (method === 'efectivo') {
              return (
                <div className="sale-split-efectivo" key={method}>
                  <div className="field">
                    <label>Monto en efectivo</label>
                    <input
                      type="number"
                      min="0"
                      value={splitAmounts[method] ?? ''}
                      onChange={(e) =>
                        setSplitAmounts((current) => ({ ...current, [method]: e.target.value }))
                      }
                      placeholder="0"
                    />
                  </div>
                  <div className="sale-cash-row sale-cash-row-compact">
                    <div className="field">
                      <label>Paga con</label>
                      <input
                        type="number"
                        min="0"
                        value={amountPaid}
                        onChange={(e) => setAmountPaid(e.target.value)}
                        placeholder="0"
                      />
                    </div>
                    <div className="sale-change-box">
                      <span className="muted">Vuelto</span>
                      <strong className={change > 0 ? 'sale-change-positive' : undefined}>
                        {cashDue > 0 ? formatCurrency(change) : '—'}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            }
            return (
              <div className="field" key={method}>
                <label>Monto con {label}</label>
                <input
                  type="number"
                  min="0"
                  value={splitAmounts[method] ?? ''}
                  onChange={(e) =>
                    setSplitAmounts((current) => ({ ...current, [method]: e.target.value }))
                  }
                  placeholder="0"
                />
              </div>
            );
          })
        : null}
      {paymentMode === 'dual' && selectedPayments.length === 2 ? (
        <p
          className={`split-payment-summary ${
            Math.abs(splitRemaining) > 0.01 ? 'warn' : 'ok'
          }`}
        >
          {Math.abs(splitRemaining) <= 0.01
            ? `Total cubierto: ${formatCurrency(total)}`
            : `Falta ${formatCurrency(Math.max(0, splitRemaining))} · Sobra ${formatCurrency(Math.max(0, -splitRemaining))}`}
        </p>
      ) : null}
      {selectedAliases.map(({ method, alias }) => (
        <div className="sale-alias-card" key={method}>
          <span className="muted">Alias {getPaymentMethodLabel(method, undefined, paymentMethods)}</span>
          <strong>{alias}</strong>
        </div>
      ))}

      {canAskInvoice ? (
        <>
          <h4 className="sale-section-title">Factura</h4>
          <div className="invoice-toggle-row">
            <button
              type="button"
              className={`invoice-option ${!wantsInvoice ? 'active' : ''}`}
              onClick={() => setWantsInvoice(false)}
            >
              Sin factura
            </button>
            <button
              type="button"
              className={`invoice-option ${wantsInvoice ? 'active' : ''}`}
              onClick={() => setWantsInvoice(true)}
            >
              Con factura
            </button>
          </div>
          {wantsInvoice ? (
            <>
              <div className="field" style={{ marginTop: 8 }}>
                <label>CUIT / CUIL *</label>
                <input
                  value={customerCuit}
                  onChange={(e) => setCustomerCuit(limitCuitInput(e.target.value))}
                  placeholder="20123456789"
                  inputMode="numeric"
                  maxLength={13}
                  autoComplete="off"
                />
                <p className="caja-hint">Tiene que tener 11 números (sin letras).</p>
              </div>
              <p className="caja-hint">Queda pendiente en el panel admin para emitir.</p>
            </>
          ) : null}
        </>
      ) : null}

      <div className="sale-summary-card">
        <div className="row sale-total-row">
          <span className="muted">Subtotal</span>
          <strong>{formatCurrency(subtotal)}</strong>
        </div>
        {discountAmount > 0 && (
          <div className="row sale-total-row">
            <span className="muted">Descuento</span>
            <strong style={{ color: 'var(--accent)' }}>
              -{formatCurrency(discountAmount)}
            </strong>
          </div>
        )}
        <div className="row sale-total-row sale-summary-total">
          <span>Total</span>
          <strong className="sale-total-amount">{formatCurrency(total)}</strong>
        </div>
      </div>

      {paymentMode === 'single' && hasEfectivo && (
        <div className="sale-cash-row">
          <div className="field">
            <label>El cliente paga con</label>
            <input
              type="number"
              min="0"
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              placeholder="0"
            />
          </div>
          <div className="sale-change-box">
            <span className="muted">Vuelto a dar</span>
            <strong className={change > 0 ? 'sale-change-positive' : undefined}>
              {formatCurrency(change)}
            </strong>
          </div>
        </div>
      )}

      {error ? <p className="error-text">{error}</p> : null}
      <button type="submit" className="btn btn-primary sale-register-btn" disabled={saving || savingDraft}>
        {submitLabel}
      </button>
      {!editId && (
        <button
          type="button"
          className="btn btn-ghost sale-draft-btn"
          disabled={saving || savingDraft}
          onClick={() => void handleSaveDraft()}
        >
          {savingDraft ? 'Guardando…' : 'Guardar borrador'}
        </button>
      )}
      </aside>
      </div>

      {ticketSale ? (
        <SaleTicketModal
          sale={ticketSale}
          title={editId ? 'Venta actualizada' : 'Venta registrada'}
          onClose={() => {
            setTicketSale(null);
            navigate('/sales-list');
          }}
        />
      ) : null}
    </form>
  );
}
