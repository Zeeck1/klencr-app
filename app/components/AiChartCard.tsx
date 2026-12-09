import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Svg, {
  Rect,
  Path,
  Circle,
  Line,
  Defs,
  LinearGradient,
  Stop,
  G,
} from 'react-native-svg';
import type { AiChartData, AiChartDatum } from '../lib/parseAiResponseBlocks';
import { BorderRadius, FontSize, Spacing, type ThemeColors } from '../constants/theme';

type AiChartCardProps = {
  chart: AiChartData;
  isDark: boolean;
  colors: ThemeColors;
};

const PALETTE = ['#6C5CE7', '#00CEC9', '#F59E0B', '#EC4899', '#10B981', '#3B82F6', '#EF4444', '#8B5CF6'];

function formatValue(value: number, unit?: string): string {
  const rounded = Math.abs(value) >= 100 ? Math.round(value).toLocaleString() : Number(value.toFixed(2)).toString();
  if (!unit) return rounded;
  if (unit === '$' || unit === '€' || unit === '£') return `${unit}${rounded}`;
  if (unit === '%') return `${rounded}%`;
  return `${rounded} ${unit}`;
}

function datumColor(item: AiChartDatum, idx: number): string {
  if (item.color && /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(item.color)) {
    return item.color;
  }
  return PALETTE[idx % PALETTE.length];
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcSlice(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = Math.min(359.99, Math.max(0.5, endAngle - startAngle));
  const end = startAngle + sweep;
  const startOuter = polarToCartesian(cx, cy, outerR, end);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const largeArc = sweep > 180 ? 1 : 0;

  if (innerR <= 0) {
    return [
      `M ${cx} ${cy}`,
      `L ${startOuter.x} ${startOuter.y}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 0 ${endOuter.x} ${endOuter.y}`,
      'Z',
    ].join(' ');
  }

  const startInner = polarToCartesian(cx, cy, innerR, startAngle);
  const endInner = polarToCartesian(cx, cy, innerR, end);
  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 0 ${endOuter.x} ${endOuter.y}`,
    `L ${startInner.x} ${startInner.y}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 1 ${endInner.x} ${endInner.y}`,
    'Z',
  ].join(' ');
}

export function AiChartCard({ chart, isDark, colors }: AiChartCardProps) {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [chartWidth, setChartWidth] = useState(280);

  const maxVal = useMemo(
    () => Math.max(1, ...chart.data.map((d) => Math.max(0, d.value))),
    [chart.data],
  );
  const totalVal = useMemo(
    () => chart.data.reduce((sum, d) => sum + Math.max(0, d.value), 0),
    [chart.data],
  );

  const selectedItem = selectedIdx != null ? chart.data[selectedIdx] : null;
  const cardBg = isDark ? 'rgba(255,255,255,0.05)' : colors.surface;
  const borderColor = isDark ? 'rgba(255,255,255,0.12)' : colors.border;
  const gridLineColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const trackBg = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)';

  const renderBarChart = () => {
    const svgHeight = 148;
    const padTop = 14;
    const padBottom = 10;
    const plotH = svgHeight - padTop - padBottom;
    const count = chart.data.length;
    const gap = Math.max(8, Math.min(18, chartWidth / (count * 3.5)));
    const barW = Math.max(14, Math.min(44, (chartWidth - gap * (count + 1)) / count));
    const totalBarsW = count * barW + (count - 1) * gap;
    const startX = Math.max(4, (chartWidth - totalBarsW) / 2);

    return (
      <View>
        <Svg width={chartWidth} height={svgHeight}>
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <Line
                key={`g-${ratio}`}
                x1={0}
                y1={y}
                x2={chartWidth}
                y2={y}
                stroke={gridLineColor}
                strokeWidth={1}
                strokeDasharray="3,4"
              />
            );
          })}
          {chart.data.map((item, idx) => {
            const ratio = Math.max(0.04, Math.max(0, item.value) / maxVal);
            const h = Math.max(6, ratio * plotH);
            const x = startX + idx * (barW + gap);
            const y = padTop + (plotH - h);
            const color = datumColor(item, idx);
            const dimmed = selectedIdx != null && selectedIdx !== idx;
            return (
              <Rect
                key={`b-${idx}`}
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={6}
                ry={6}
                fill={color}
                opacity={dimmed ? 0.35 : 0.95}
                onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
              />
            );
          })}
        </Svg>
        <View style={styles.barLabelRow}>
          {chart.data.map((item, idx) => {
            const active = selectedIdx === idx;
            return (
              <Pressable
                key={`bl-${idx}`}
                onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
                style={styles.barLabelCell}
              >
                <Text
                  style={[
                    styles.axisLabel,
                    { color: active ? colors.primary : colors.textSecondary },
                    active && styles.axisLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                <Text style={[styles.axisVal, { color: colors.textTertiary }]} numberOfLines={1}>
                  {formatValue(item.value, chart.unit)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderLineChart = () => {
    const svgHeight = 148;
    const padX = 16;
    const padTop = 16;
    const padBottom = 14;
    const plotW = Math.max(40, chartWidth - padX * 2);
    const plotH = svgHeight - padTop - padBottom;
    const count = chart.data.length;
    const accent = chart.data[0]?.color || colors.primary;

    const points = chart.data.map((item, idx) => {
      const x = count === 1 ? padX + plotW / 2 : padX + (idx / (count - 1)) * plotW;
      const ratio = Math.max(0, item.value) / maxVal;
      const y = padTop + plotH * (1 - ratio);
      return { x, y, item, idx };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : '';

    return (
      <View>
        <Svg width={chartWidth} height={svgHeight}>
          <Defs>
            <LinearGradient id="aiLineFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={accent} stopOpacity={isDark ? 0.34 : 0.24} />
              <Stop offset="1" stopColor={accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = padTop + plotH * (1 - ratio);
            return (
              <Line
                key={`lg-${ratio}`}
                x1={padX}
                y1={y}
                x2={chartWidth - padX}
                y2={y}
                stroke={gridLineColor}
                strokeWidth={1}
                strokeDasharray="3,4"
              />
            );
          })}
          {areaPath ? <Path d={areaPath} fill="url(#aiLineFill)" /> : null}
          {points.length > 1 ? (
            <Path
              d={linePath}
              fill="none"
              stroke={accent}
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}
          {points.map((p) => {
            const active = selectedIdx === p.idx;
            return (
              <G key={`pt-${p.idx}`}>
                <Circle
                  cx={p.x}
                  cy={p.y}
                  r={active ? 6.5 : 4.5}
                  fill={isDark ? '#141420' : '#FFFFFF'}
                  stroke={accent}
                  strokeWidth={2.5}
                  onPress={() => setSelectedIdx((prev) => (prev === p.idx ? null : p.idx))}
                />
              </G>
            );
          })}
        </Svg>
        <View style={styles.barLabelRow}>
          {chart.data.map((item, idx) => {
            const active = selectedIdx === idx;
            return (
              <Pressable
                key={`ll-${idx}`}
                onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
                style={styles.barLabelCell}
              >
                <Text
                  style={[
                    styles.axisLabel,
                    { color: active ? colors.primary : colors.textSecondary },
                    active && styles.axisLabelActive,
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderPieChart = (donut: boolean) => {
    const size = 136;
    const cx = size / 2;
    const cy = size / 2;
    const outerR = 58;
    const innerR = donut ? 34 : 0;
    const denom = totalVal > 0 ? totalVal : 1;
    let angle = 0;

    const slices = chart.data.map((item, idx) => {
      const share = Math.max(0, item.value) / denom;
      const sweep = share * 360;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      return {
        item,
        idx,
        share,
        color: datumColor(item, idx),
        d: describeArcSlice(cx, cy, outerR, innerR, start, end),
      };
    });

    return (
      <View style={styles.pieRow}>
        <Svg width={size} height={size}>
          {slices.map((s) => {
            const dimmed = selectedIdx != null && selectedIdx !== s.idx;
            return (
              <Path
                key={`sl-${s.idx}`}
                d={s.d}
                fill={s.color}
                opacity={dimmed ? 0.35 : 0.96}
                onPress={() => setSelectedIdx((prev) => (prev === s.idx ? null : s.idx))}
              />
            );
          })}
        </Svg>

        <View style={styles.legend}>
          {slices.map((s) => {
            const active = selectedIdx === s.idx;
            const pct = Math.round(s.share * 100);
            return (
              <Pressable
                key={`leg-${s.idx}`}
                onPress={() => setSelectedIdx((prev) => (prev === s.idx ? null : s.idx))}
                style={styles.legendRow}
              >
                <View style={[styles.legendDot, { backgroundColor: s.color }]} />
                <Text
                  style={[
                    styles.legendLabel,
                    { color: active ? colors.text : colors.textSecondary },
                    active && { fontWeight: '700' },
                  ]}
                  numberOfLines={1}
                >
                  {s.item.label}
                </Text>
                <Text style={[styles.legendVal, { color: colors.text }]}>
                  {chart.unit ? formatValue(s.item.value, chart.unit) : `${pct}%`}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  };

  const renderProgressChart = () => (
    <View style={styles.progressList}>
      {chart.data.map((item, idx) => {
        const pct = Math.max(0, Math.min(100, (Math.max(0, item.value) / maxVal) * 100));
        const color = datumColor(item, idx);
        return (
          <Pressable
            key={`pr-${idx}`}
            onPress={() => setSelectedIdx((prev) => (prev === idx ? null : idx))}
            style={styles.progressItem}
          >
            <View style={styles.progressHeader}>
              <Text style={[styles.progressLabel, { color: colors.text }]} numberOfLines={1}>
                {item.label}
              </Text>
              <Text style={[styles.progressValue, { color: colors.textSecondary }]}>
                {formatValue(item.value, chart.unit)}
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: trackBg }]}>
              <View style={[styles.progressFill, { width: `${Math.round(pct * 10) / 10}%`, backgroundColor: color }]} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <Pressable
      onPress={(e) => e?.stopPropagation?.()}
      style={[styles.card, { backgroundColor: cardBg, borderColor }]}
      onLayout={(e) => {
        const w = Math.floor(e.nativeEvent.layout.width - Spacing.md * 2);
        if (w > 80 && Math.abs(w - chartWidth) > 2) setChartWidth(w);
      }}
    >
      {chart.title || selectedItem ? (
        <View style={styles.header}>
          <View style={styles.headerText}>
            {chart.title ? (
              <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
                {chart.title}
              </Text>
            ) : null}
            {chart.subtitle ? (
              <Text style={[styles.subtitle, { color: colors.textTertiary }]} numberOfLines={1}>
                {chart.subtitle}
              </Text>
            ) : null}
          </View>
          {selectedItem ? (
            <View style={[styles.selectedPill, { backgroundColor: colors.primary + '20' }]}>
              <Text style={[styles.selectedPillText, { color: colors.primary }]} numberOfLines={1}>
                {selectedItem.label}: {formatValue(selectedItem.value, chart.unit)}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {chart.chartType === 'bar'
        ? renderBarChart()
        : chart.chartType === 'line'
          ? renderLineChart()
          : chart.chartType === 'pie'
            ? renderPieChart(false)
            : chart.chartType === 'donut'
              ? renderPieChart(true)
              : renderProgressChart()}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    borderRadius: BorderRadius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: FontSize.sm + 1,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },
  selectedPill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    maxWidth: '55%',
  },
  selectedPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  barLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    gap: 4,
    marginTop: 4,
  },
  barLabelCell: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
  },
  axisLabel: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  axisLabelActive: {
    fontWeight: '800',
  },
  axisVal: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  pieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  legend: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  legendLabel: {
    flex: 1,
    fontSize: FontSize.xs + 1,
    minWidth: 0,
  },
  legendVal: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressList: {
    gap: Spacing.sm + 2,
  },
  progressItem: {
    gap: 5,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  progressLabel: {
    flex: 1,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  progressValue: {
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 8,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: BorderRadius.full,
  },
});
