import { DEFAULT_BRAND_ID } from '@advance-coat/shared';
import { useBrand } from '../../context/BrandContext';
import { PaymentMethodsEditor } from '../../components/PaymentMethodsEditor';

export function AdminPaymentsPage() {
  const { brand, limits, refreshBrand } = useBrand();

  if (!brand) {
    return <div className="muted">Cargando marca…</div>;
  }

  const canConfigure = brand.id === DEFAULT_BRAND_ID || limits.multiPayment;

  return (
    <div className="admin-payments-page">
      <PaymentMethodsEditor
        brand={brand}
        canConfigure={canConfigure}
        onSaved={refreshBrand}
      />
    </div>
  );
}
