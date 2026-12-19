import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Product, Sale } from '@advance-coat/shared';
import {
  formatCurrency,
  createDefaultPeriod,
  isDateInRange,
  formatPeriodLabel,
  formatDateRangeLabel,
  getPrecedingRange,
  getPresetRange,
  computeResinAccounting,
  buildResinAccountingCatalogMap,
  RESIN_UNIT_LABELS,
  type ResinUnitKey,
  type PeriodSelection,
  isAdvanceBrand,
  isBrandAdminRole,
  isSuperAdminRole,
} from '@advance-coat/shared';
import { getSales } from '../services/sales';
import { getProducts } from '../services/products';
import { PeriodFilter } from '../components/PeriodFilter';
import { useAuth } from '../context/AuthContext';
import { useBrand } from '../context/BrandContext';
import {
  getTopProducts,
  getPaymentMethodRevenueStats,
  getCategoryRevenueStats,
  getMonthlyComparison,
  getAverageTicket,
  getStockLevelStats,
  getTotalUnitsSold,
  getSellerRevenueStats,
  getTotalCustomers,
  getStockByCategory,
  truncateLabel,
  buildPeriodComparison,
} from '../services/stats';

function formatPct(value: number | null): string {
  if (value == null) return 'Sin base';
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded}%`;
}

function pctClass(value: number | null): string {
  if (value == null) return 'stats-delta-neutral';
  if (value > 0) return 'stats-delta-up';
  if (value < 0) return 'stats-delta-down';
  return 'stats-delta-neutral';
}

function RankRow({
  rank,
  label,
  primary,
  secondary,
  percent,
  color = 'var(--accent)',
}: {
  rank: number;
  label: string;
  primary: string;
  secondary?: string;
  percent: number;
  color?: string;
}) {
  return (
    <div className="stats-rank-row">
      <span className="stats-rank-index">{rank}</span>
      <div className="stats-rank-body">
        <div className="stats-rank-top">
          <span className="stats-rank-label" title={label}>
            {label}
          </span>
          <strong className="stats-rank-value">{primary}</strong>
        </div>
        {secondary ? <div className="stats-rank-secondary">{secondary}</div> : null}
        <div className="stats-rank-track">
          <div
            className="stats-rank-fill"
            style={{ width: `${Math.max(4, Math.min(100, percent))}%`, background: color }}
          />
        </div>
      </div>
    </div>
  );
}

export function StatisticsPage() {
  const { profile } = useAuth();
  const { limits, brand, loading: brandLoading } = useBrand();
  const isAdvance = isAdvanceBrand(brand?.id);
  const [sales, setSales] = useState<Sale[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<PeriodSelection>(createDefaultPeriod());
  const [period1, setPeriod1] = useState<PeriodSelection>(() => ({
    preset: 'last_month',
    range: getPresetRange('last_month'),
  }));
  const [period2, setPeriod2] = useState<PeriodSelection>(() => ({
    preset: 'custom',
    range: getPrecedingRange(getPresetRange('last_month')),
  }));

  useEffect(() => {
    if (brandLoading) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [s, p] = await Promise.all([getSales(), getProducts()]);
        if (!cancelled) {
          setSales(s);
          setProducts(p);
        }
      } catch (err) {
        console.error('Error cargando estadísticas:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [brand?.id, brandLoading]);

  const filtered = useMemo(
    () => sales.filter((sale) => isDateInRange(sale.date, period.range)),
    [sales, period]
  );

  const periodComparison = useMemo(
    () => buildPeriodComparison(sales, period1.range, period2.range),
    [sales, period1.range, period2.range]
  );

  const revenue = useMemo(
    () => filtered.reduce((sum, s) => sum + s.total, 0),
    [filtered]
  );
  const unitsSold = useMemo(() => getTotalUnitsSold(filtered), [filtered]);
  const customers = useMemo(() => getTotalCustomers(filtered), [filtered]);
  const avgTicket = useMemo(() => getAverageTicket(filtered), [filtered]);
  const topProducts = useMemo(() => getTopProducts(filtered, 8), [filtered]);
  const topByRevenue = useMemo(() => {
    return [...getTopProducts(filtered, 100)].sort((a, b) => b.revenue - a.revenue).slice(0, 8);
  }, [filtered]);
  const payments = useMemo(() => getPaymentMethodRevenueStats(filtered), [filtered]);
  const categories = useMemo(() => getCategoryRevenueStats(filtered), [filtered]);
  const sellers = useMemo(() => getSellerRevenueStats(filtered), [filtered]);
  const monthly = useMemo(() => getMonthlyComparison(sales, 6), [sales]);
  const stockLevels = useMemo(() => getStockLevelStats(products), [products]);
  const stockByCategory = useMemo(() => getStockByCategory(products), [products]);
  const resinTotals = useMemo(
    () =>
      isAdvance
        ? computeResinAccounting(filtered, {
            catalogPrices: buildResinAccountingCatalogMap(products),
          })
        : null,
    [filtered, products, isAdvance]
  );

  const resinUnitKeys: ResinUnitKey[] = [
    '150g',
    '300g',
    '750g',
    '1.5kg',
    '3kg',
    'catalizador',
    'dr',
    'bel',
  ];

  const maxProductQty = topProducts[0]?.quantity ?? 1;
  const maxProductRevenue = topByRevenue[0]?.revenue ?? 1;
  const paymentTotal = payments.reduce((sum, p) => sum + p.value, 0) || 1;
  const maxCategory = categories[0]?.value ?? 1;
  const sellerTotal = sellers.reduce((sum, item) => sum + item.value, 0) || 1;
  const dominantPayment = payments[0];

  if (!limits.statistics || (!isBrandAdminRole(profile?.role) && !isSuperAdminRole(profile?.role))) {
    return <Navigate to="/app" replace />;
  }

  if (loading) return <div className="loading-screen">Cargando estadísticas…</div>;

  return (
    <div className="stats-page">
      <div className="page-header">
        <div>
          <h3 style={{ margin: 0 }}>Estadísticas</h3>
          <p>{formatPeriodLabel(period)}</p>
        </div>
      </div>

      <PeriodFilter value={period} onChange={setPeriod} />

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Recaudación</div>
          <div className="kpi-value">{formatCurrency(revenue)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ventas</div>
          <div className="kpi-value">{filtered.length}</div>
          <div className="kpi-hint">{unitsSold} unidades</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ticket promedio</div>
          <div className="kpi-value">{formatCurrency(avgTicket)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Clientes</div>
          <div className="kpi-value">{customers}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Medio dominante</div>
          <div className="kpi-value kpi-value-sm">
            {dominantPayment ? dominantPayment.label : '—'}
          </div>
          {dominantPayment ? (
            <div className="kpi-hint">
              {Math.round((dominantPayment.value / paymentTotal) * 100)}% ·{' '}
              {formatCurrency(dominantPayment.value)}
            </div>
          ) : null}
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Top producto</div>
          <div className="kpi-value kpi-value-sm" title={topProducts[0]?.name}>
            {topProducts[0] ? truncateLabel(topProducts[0].name, 22) : '—'}
          </div>
          {topProducts[0] ? (
            <div className="kpi-hint">
              {topProducts[0].quantity} u. · {formatCurrency(topProducts[0].revenue)}
            </div>
          ) : null}
        </div>
      </div>

      <div className="stats-grid">
        <div className="card">
          <h3 className="card-title">Productos más vendidos</h3>
          <p className="card-subtitle">Por unidades en el período</p>
          {topProducts.length === 0 ? (
            <p className="muted">Sin ventas en este período.</p>
          ) : (
            <div className="stats-rank-list">
              {topProducts.map((item, index) => (
                <RankRow
                  key={`${item.name}-${index}`}
                  rank={index + 1}
                  label={item.name}
                  primary={`${item.quantity} u.`}
                  secondary={formatCurrency(item.revenue)}
                  percent={(item.quantity / maxProductQty) * 100}
                />
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Ingresos por medio de pago</h3>
          <p className="card-subtitle">Participación del período</p>
          {payments.length === 0 ? (
            <p className="muted">Sin datos de pago.</p>
          ) : (
            <div className="stats-payment-layout">
              <div className="stats-donut">
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={payments}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {payments.map((entry) => (
                        <Cell key={entry.label} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => formatCurrency(v)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="stats-rank-list">
                {payments.map((item, index) => {
                  const pct = Math.round((item.value / paymentTotal) * 100);
                  return (
                    <RankRow
                      key={item.label}
                      rank={index + 1}
                      label={item.label}
                      primary={formatCurrency(item.value)}
                      secondary={`${pct}% del total`}
                      percent={pct}
                      color={item.color}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Mayor recaudación por producto</h3>
          <p className="card-subtitle">Top por $ (no solo unidades)</p>
          {topByRevenue.length === 0 ? (
            <p className="muted">Sin ventas en este período.</p>
          ) : (
            <div className="stats-rank-list">
              {topByRevenue.map((item, index) => (
                <RankRow
                  key={`rev-${item.name}-${index}`}
                  rank={index + 1}
                  label={item.name}
                  primary={formatCurrency(item.revenue)}
                  secondary={`${item.quantity} unidades`}
                  percent={(item.revenue / maxProductRevenue) * 100}
                  color="#1A1A2E"
                />
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Ventas por vendedor</h3>
          <p className="card-subtitle">Quién cerró más $ en el período (mes actual por defecto)</p>
          {sellers.length === 0 ? (
            <p className="muted">Sin datos de vendedor.</p>
          ) : (
            <div className="stats-rank-list">
              {sellers.map((item, index) => {
                const pct = Math.round((item.value / sellerTotal) * 100);
                return (
                  <RankRow
                    key={item.label}
                    rank={index + 1}
                    label={item.label}
                    primary={formatCurrency(item.value)}
                    secondary={`${pct}% del total`}
                    percent={pct}
                    color="#6366F1"
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isAdvance && resinTotals ? (
        <div className="card stats-resin-card">
          <h3 className="card-title">Contabilización resina</h3>
          <p className="card-subtitle">
            Unidades y plata del período · Grupo resina vs extras (DR, BEL y resto)
          </p>
          <div className="stats-resin-grid">
            <div>
              <h4 className="stats-section-title">Unidades vendidas</h4>
              <div className="stats-resin-units">
                {resinUnitKeys.map((key) => (
                  <div key={key} className="stats-resin-unit-chip">
                    <strong>{resinTotals.units[key]}</strong>
                    <span>{RESIN_UNIT_LABELS[key]}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="stats-resin-money">
              <div className="stats-resin-money-row">
                <span>Recibido resina (incl. catalizadores)</span>
                <strong>{formatCurrency(resinTotals.resinMoney)}</strong>
              </div>
              <div className="stats-resin-money-row">
                <span>Plata de extras (DR, BEL y resto)</span>
                <strong>{formatCurrency(resinTotals.extrasMoney)}</strong>
              </div>
              <div className="stats-resin-money-row stats-resin-money-total">
                <span>Total contabilizado</span>
                <strong>
                  {formatCurrency(resinTotals.resinMoney + resinTotals.extrasMoney)}
                </strong>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <div className="stats-grid stats-grid-bottom">
        <div className="card">
          <h3 className="card-title">Comparativa mensual</h3>
          <p className="card-subtitle">Últimos 6 meses (todas las ventas)</p>
          <div className="stats-chart-box">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={monthly} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECF4" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v) =>
                    v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                  }
                />
                <Tooltip
                  formatter={(v: number) => formatCurrency(v)}
                  labelFormatter={(label) => String(label)}
                />
                <Bar dataKey="revenue" fill="#1A1A2E" name="Recaudación" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">Categorías</h3>
          <p className="card-subtitle">
            {isAdvance
              ? 'Ingresos del período'
              : 'Ingresos del período · categorías de productos de tu marca'}
          </p>
          {categories.length === 0 ? (
            <p className="muted">Sin categorías.</p>
          ) : (
            <div className="stats-rank-list">
              {categories.slice(0, 8).map((item, index) => (
                <RankRow
                  key={item.label}
                  rank={index + 1}
                  label={item.label}
                  primary={formatCurrency(item.value)}
                  percent={(item.value / maxCategory) * 100}
                  color="#10B981"
                />
              ))}
            </div>
          )}
          <hr className="stats-divider" />
          <h4 className="stats-section-title">Estado de stock</h4>
          <div className="stats-stock-row">
            {stockLevels.map((s) => (
              <div key={s.label} className="stats-stock-chip" style={{ borderColor: s.color }}>
                <span style={{ color: s.color }}>{s.value}</span>
                <small>{s.label}</small>
              </div>
            ))}
          </div>
          {!isAdvance && stockByCategory.length > 0 ? (
            <>
              <h4 className="stats-section-title" style={{ marginTop: 16 }}>
                Stock por categoría
              </h4>
              <div className="stats-rank-list">
                {stockByCategory.slice(0, 8).map((item, index) => (
                  <RankRow
                    key={item.label}
                    rank={index + 1}
                    label={item.label || 'Sin categoría'}
                    primary={`${item.stock} u.`}
                    secondary={`${item.products} producto${item.products === 1 ? '' : 's'}`}
                    percent={
                      (item.stock / Math.max(1, stockByCategory[0]?.stock ?? 1)) * 100
                    }
                    color="#F59E0B"
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <div className="card stats-compare-card">
        <h3 className="card-title">Comparativa período 1 vs período 2</h3>
        <p className="card-subtitle">
          Gráfico de líneas con cantidad de ventas y recaudación · alineado por día del período
        </p>

        <div className="stats-compare-periods">
          <div className="stats-compare-period">
            <h4 className="stats-section-title">Período 1</h4>
            <PeriodFilter value={period1} onChange={setPeriod1} />
            <p className="muted">{formatDateRangeLabel(period1.range)}</p>
          </div>
          <div className="stats-compare-period">
            <h4 className="stats-section-title">Período 2</h4>
            <PeriodFilter value={period2} onChange={setPeriod2} />
            <p className="muted">{formatDateRangeLabel(period2.range)}</p>
          </div>
        </div>

        <div className="kpi-grid stats-compare-kpis">
          <div className="kpi-card">
            <div className="kpi-label">Recaudación P1 → P2</div>
            <div className="kpi-value">{formatCurrency(periodComparison.current.revenue)}</div>
            <div className="kpi-hint">
              P2: {formatCurrency(periodComparison.previous.revenue)}
            </div>
            <div className={`kpi-hint ${pctClass(periodComparison.revenueChangePct)}`}>
              {formatPct(periodComparison.revenueChangePct)} vs período 2
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Ventas P1 → P2</div>
            <div className="kpi-value">{periodComparison.current.salesCount}</div>
            <div className="kpi-hint">P2: {periodComparison.previous.salesCount}</div>
            <div className={`kpi-hint ${pctClass(periodComparison.salesChangePct)}`}>
              {formatPct(periodComparison.salesChangePct)} vs período 2
            </div>
          </div>
        </div>

        <div className="stats-chart-box stats-compare-chart-box">
          <ResponsiveContainer width="100%" height={360}>
            <LineChart
              data={periodComparison.chart}
              margin={{ top: 12, right: 28, left: 4, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E8ECF4" vertical={false} />
              <XAxis
                dataKey="index"
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                tickMargin={10}
                minTickGap={28}
                interval="preserveStartEnd"
                tickFormatter={(value) => String(value).replace(/^Día\s+/i, '')}
              />
              <YAxis
                yAxisId="revenue"
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                width={52}
                tickMargin={6}
                tickFormatter={(v) =>
                  Number(v) >= 1000 ? `${Math.round(Number(v) / 1000)}k` : String(v)
                }
              />
              <YAxis
                yAxisId="count"
                orientation="right"
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                width={36}
                tickMargin={6}
                allowDecimals={false}
              />
              <Tooltip
                labelFormatter={(label) => String(label)}
                formatter={(value: number, name: string) => {
                  if (String(name).toLowerCase().includes('recaud')) {
                    return [formatCurrency(value), name];
                  }
                  return [value, name];
                }}
                contentStyle={{ borderRadius: 10, borderColor: '#E2E8F0' }}
              />
              <Legend
                verticalAlign="top"
                align="center"
                height={36}
                iconType="plainline"
                wrapperStyle={{ paddingBottom: 8, fontSize: 12 }}
              />
              <Line
                yAxisId="revenue"
                type="monotone"
                dataKey="currentRevenue"
                name="Recaudación P1"
                stroke="#2563EB"
                strokeWidth={2.5}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="revenue"
                type="monotone"
                dataKey="previousRevenue"
                name="Recaudación P2"
                stroke="#93C5FD"
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="count"
                type="monotone"
                dataKey="currentCount"
                name="Ventas P1"
                stroke="#059669"
                strokeWidth={2.5}
                dot={false}
                connectNulls
              />
              <Line
                yAxisId="count"
                type="monotone"
                dataKey="previousCount"
                name="Ventas P2"
                stroke="#6EE7B7"
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={false}
                connectNulls
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="stats-compare-hint">
          Izquierda: plata ($) · Derecha: cantidad de ventas · El número del eje X es el día del
          período (1 = primer día)
        </p>
      </div>
    </div>
  );
}
