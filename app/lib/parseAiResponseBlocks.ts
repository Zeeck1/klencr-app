import { parseAiResponseSegments, type ParseAiResponseSegmentsOptions } from './parseAiResponseLinks';

export type AiTableAlignment = 'left' | 'center' | 'right';

export type AiTableData = {
  headers: string[];
  alignments: AiTableAlignment[];
  rows: string[][];
};

export type AiProductItem = {
  name: string;
  price?: string;
  originalPrice?: string;
  rating?: number;
  reviewCount?: number | string;
  badge?: string;
  merchant?: string;
  description?: string;
  imageUrl?: string;
  url?: string;
  ctaLabel?: string;
};

export type AiActionButtonItem = {
  label: string;
  action?: 'open' | 'copy' | 'share' | 'search';
  url?: string;
  value?: string;
  variant?: 'primary' | 'secondary' | 'outline';
  icon?: string;
};

export type AiChartDatum = {
  label: string;
  value: number;
  color?: string;
};

export type AiChartData = {
  chartType: 'bar' | 'line' | 'pie' | 'donut' | 'progress';
  title?: string;
  subtitle?: string;
  unit?: string;
  data: AiChartDatum[];
};

export type AiExpandableSectionItem = {
  title: string;
  content: string;
  defaultOpen?: boolean;
};

export type AiMapData = {
  title: string;
  address?: string;
  lat?: number;
  lng?: number;
  description?: string;
  url?: string;
  category?: string;
};

export type AiCalloutTone = 'info' | 'tip' | 'warning' | 'important' | 'caution';

export type AiCalloutData = {
  tone: AiCalloutTone;
  title?: string;
  content: string;
};

export type AiStatItem = {
  label: string;
  value: string;
  change?: string;
  trend?: 'up' | 'down' | 'neutral';
};

export type AiChecklistItem = {
  text: string;
  checked: boolean;
};

export type AiResponseBlock =
  | { type: 'text'; text: string }
  | { type: 'code'; code: string; language?: string }
  | { type: 'link'; url: string; label?: string }
  | { type: 'image'; url: string; alt?: string }
  | { type: 'video'; url: string; label?: string }
  | { type: 'table'; table: AiTableData }
  | { type: 'products'; items: AiProductItem[] }
  | { type: 'buttons'; items: AiActionButtonItem[] }
  | { type: 'chart'; chart: AiChartData }
  | { type: 'expandable'; items: AiExpandableSectionItem[] }
  | { type: 'map'; map: AiMapData }
  | { type: 'callout'; callout: AiCalloutData }
  | { type: 'stats'; items: AiStatItem[] }
  | { type: 'checklist'; items: AiChecklistItem[] };

type FenceMatch = {
  openIndex: number;
  closeEnd: number;
  language: string;
  code: string;
};

function nextCodeFence(source: string, from: number): FenceMatch | null {
  const openIndex = source.indexOf('```', from);
  if (openIndex === -1) return null;

  const afterOpen = openIndex + 3;
  const tail = source.slice(afterOpen);
  const langMatch = tail.match(/^([a-zA-Z0-9_+#.-]*)(?:\r?\n|\r|$)/);
  const language = langMatch?.[1]?.trim() ?? '';
  const headerLen = langMatch?.[0]?.length ?? 0;
  const codeStart = afterOpen + headerLen;

  const closeIndex = source.indexOf('```', codeStart);
  if (closeIndex === -1) {
    const code = source.slice(codeStart).replace(/\n$/, '');
    return {
      openIndex,
      closeEnd: source.length,
      language,
      code,
    };
  }

  const code = source.slice(codeStart, closeIndex).replace(/\n$/, '');
  return {
    openIndex,
    closeEnd: closeIndex + 3,
    language,
    code,
  };
}

function safeParseJson(raw: string): unknown | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

function asNonEmptyString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const t = val.trim();
  return t ? t : undefined;
}

function asFiniteNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const n = Number(val.trim().replace(/,/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function asSafeHttpUrl(val: unknown): string | undefined {
  const s = asNonEmptyString(val);
  if (!s) return undefined;
  if (/^https?:\/\/\S+$/i.test(s)) return s;
  return undefined;
}

function parseProductsPayload(parsed: unknown): AiProductItem[] | null {
  const rawList = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null
      ? Array.isArray((parsed as Record<string, unknown>).products)
        ? ((parsed as Record<string, unknown>).products as unknown[])
        : Array.isArray((parsed as Record<string, unknown>).items)
          ? ((parsed as Record<string, unknown>).items as unknown[])
          : [parsed]
      : [];

  const items: AiProductItem[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'object' || entry === null) continue;
    const obj = entry as Record<string, unknown>;
    const name = asNonEmptyString(obj.name) ?? asNonEmptyString(obj.title);
    if (!name) continue;
    const priceRaw = obj.price;
    const price =
      typeof priceRaw === 'number' && Number.isFinite(priceRaw)
        ? `$${priceRaw.toFixed(2)}`
        : asNonEmptyString(priceRaw);
    const originalPriceRaw = obj.originalPrice ?? obj.original_price ?? obj.compareAtPrice;
    const originalPrice =
      typeof originalPriceRaw === 'number' && Number.isFinite(originalPriceRaw)
        ? `$${originalPriceRaw.toFixed(2)}`
        : asNonEmptyString(originalPriceRaw);
    const rating = asFiniteNumber(obj.rating);
    const reviewRaw = obj.reviewCount ?? obj.reviews ?? obj.review_count;
    const reviewCount =
      typeof reviewRaw === 'number' || typeof reviewRaw === 'string' ? reviewRaw : undefined;

    items.push({
      name,
      price,
      originalPrice,
      rating: rating != null ? Math.max(0, Math.min(5, rating)) : undefined,
      reviewCount,
      badge: asNonEmptyString(obj.badge) ?? asNonEmptyString(obj.tag),
      merchant: asNonEmptyString(obj.merchant) ?? asNonEmptyString(obj.brand) ?? asNonEmptyString(obj.store),
      description: asNonEmptyString(obj.description) ?? asNonEmptyString(obj.subtitle),
      imageUrl: asSafeHttpUrl(obj.imageUrl ?? obj.image_url ?? obj.image),
      url: asSafeHttpUrl(obj.url ?? obj.link),
      ctaLabel: asNonEmptyString(obj.ctaLabel ?? obj.cta_label ?? obj.cta),
    });
  }

  return items.length > 0 ? items : null;
}

function parseButtonsPayload(parsed: unknown): AiActionButtonItem[] | null {
  const rawList = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null
      ? Array.isArray((parsed as Record<string, unknown>).buttons)
        ? ((parsed as Record<string, unknown>).buttons as unknown[])
        : Array.isArray((parsed as Record<string, unknown>).actions)
          ? ((parsed as Record<string, unknown>).actions as unknown[])
          : [parsed]
      : [];

  const items: AiActionButtonItem[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'object' || entry === null) continue;
    const obj = entry as Record<string, unknown>;
    const label = asNonEmptyString(obj.label) ?? asNonEmptyString(obj.title) ?? asNonEmptyString(obj.text);
    if (!label) continue;
    const url = asSafeHttpUrl(obj.url ?? obj.link);
    const rawAction = asNonEmptyString(obj.action)?.toLowerCase();
    const action: AiActionButtonItem['action'] =
      rawAction === 'copy' || rawAction === 'share' || rawAction === 'search' || rawAction === 'open'
        ? rawAction
        : url
          ? 'open'
          : 'copy';
    const rawVariant = asNonEmptyString(obj.variant)?.toLowerCase();
    const variant: AiActionButtonItem['variant'] =
      rawVariant === 'primary' || rawVariant === 'secondary' || rawVariant === 'outline'
        ? rawVariant
        : items.length === 0
          ? 'primary'
          : 'secondary';

    items.push({
      label,
      action,
      url,
      value: asNonEmptyString(obj.value) ?? asNonEmptyString(obj.query) ?? url ?? label,
      variant,
      icon: asNonEmptyString(obj.icon),
    });
  }

  return items.length > 0 ? items : null;
}

function parseChartPayload(parsed: unknown): AiChartData | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const rawData = Array.isArray(obj.data)
    ? obj.data
    : Array.isArray(obj.series)
      ? obj.series
      : Array.isArray(obj.values)
        ? obj.values
        : null;
  if (!rawData) return null;

  const data: AiChartDatum[] = [];
  for (const item of rawData) {
    if (typeof item !== 'object' || item === null) continue;
    const d = item as Record<string, unknown>;
    const label = asNonEmptyString(d.label) ?? asNonEmptyString(d.name) ?? asNonEmptyString(d.x);
    const value = asFiniteNumber(d.value ?? d.y ?? d.count ?? d.score);
    if (!label || value == null) continue;
    data.push({
      label,
      value,
      color: asNonEmptyString(d.color),
    });
  }

  if (data.length === 0) return null;

  const rawType = (asNonEmptyString(obj.type) ?? asNonEmptyString(obj.chartType) ?? 'bar').toLowerCase();
  const chartType: AiChartData['chartType'] =
    rawType === 'line' || rawType === 'area'
      ? 'line'
      : rawType === 'pie'
        ? 'pie'
        : rawType === 'donut' || rawType === 'doughnut'
          ? 'donut'
          : rawType === 'progress' || rawType === 'horizontal'
            ? 'progress'
            : 'bar';

  return {
    chartType,
    title: asNonEmptyString(obj.title),
    subtitle: asNonEmptyString(obj.subtitle),
    unit: asNonEmptyString(obj.unit),
    data,
  };
}

function parseMapPayload(parsed: unknown): AiMapData | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const title = asNonEmptyString(obj.title) ?? asNonEmptyString(obj.name) ?? asNonEmptyString(obj.place);
  const address = asNonEmptyString(obj.address) ?? asNonEmptyString(obj.location);
  const lat = asFiniteNumber(obj.lat ?? obj.latitude);
  const lng = asFiniteNumber(obj.lng ?? obj.lon ?? obj.longitude);
  const url = asSafeHttpUrl(obj.url ?? obj.link);

  if (!title && !address && (lat == null || lng == null)) return null;

  return {
    title: title ?? address ?? 'Location',
    address,
    lat,
    lng,
    description: asNonEmptyString(obj.description) ?? asNonEmptyString(obj.note),
    url,
    category: asNonEmptyString(obj.category),
  };
}

function parseExpandablePayload(parsed: unknown): AiExpandableSectionItem[] | null {
  const rawList = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null
      ? Array.isArray((parsed as Record<string, unknown>).sections)
        ? ((parsed as Record<string, unknown>).sections as unknown[])
        : Array.isArray((parsed as Record<string, unknown>).items)
          ? ((parsed as Record<string, unknown>).items as unknown[])
          : [parsed]
      : [];

  const items: AiExpandableSectionItem[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'object' || entry === null) continue;
    const obj = entry as Record<string, unknown>;
    const title = asNonEmptyString(obj.title) ?? asNonEmptyString(obj.summary) ?? asNonEmptyString(obj.heading);
    const content = asNonEmptyString(obj.content) ?? asNonEmptyString(obj.body) ?? asNonEmptyString(obj.text);
    if (!title || !content) continue;
    items.push({
      title,
      content,
      defaultOpen: obj.defaultOpen === true || obj.open === true,
    });
  }
  return items.length > 0 ? items : null;
}

function normalizeCalloutTone(raw?: string): AiCalloutTone {
  const t = (raw ?? '').trim().toLowerCase();
  if (t === 'tip' || t === 'protip' || t === 'pro-tip' || t === 'success') return 'tip';
  if (t === 'warning' || t === 'warn' || t === 'alert') return 'warning';
  if (t === 'important' || t === 'highlight' || t === 'takeaway' || t === 'key' || t === 'summary') {
    return 'important';
  }
  if (t === 'caution' || t === 'danger' || t === 'error') return 'caution';
  return 'info';
}

function parseCalloutPayload(parsed: unknown): AiCalloutData | null {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const obj = parsed as Record<string, unknown>;
  const content = asNonEmptyString(obj.content) ?? asNonEmptyString(obj.body) ?? asNonEmptyString(obj.text);
  if (!content) return null;
  return {
    tone: normalizeCalloutTone(asNonEmptyString(obj.tone) ?? asNonEmptyString(obj.type)),
    title: asNonEmptyString(obj.title),
    content,
  };
}

function parseStatsPayload(parsed: unknown): AiStatItem[] | null {
  const rawList = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null
      ? Array.isArray((parsed as Record<string, unknown>).stats)
        ? ((parsed as Record<string, unknown>).stats as unknown[])
        : Array.isArray((parsed as Record<string, unknown>).metrics)
          ? ((parsed as Record<string, unknown>).metrics as unknown[])
          : Array.isArray((parsed as Record<string, unknown>).items)
            ? ((parsed as Record<string, unknown>).items as unknown[])
            : [parsed]
      : [];

  const items: AiStatItem[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'object' || entry === null) continue;
    const obj = entry as Record<string, unknown>;
    const label = asNonEmptyString(obj.label) ?? asNonEmptyString(obj.title) ?? asNonEmptyString(obj.name);
    const valRaw = obj.value;
    const value =
      typeof valRaw === 'number' && Number.isFinite(valRaw)
        ? String(valRaw)
        : asNonEmptyString(valRaw);
    if (!label || !value) continue;
    const rawTrend = asNonEmptyString(obj.trend)?.toLowerCase();
    const trend: AiStatItem['trend'] =
      rawTrend === 'up' || rawTrend === 'positive'
        ? 'up'
        : rawTrend === 'down' || rawTrend === 'negative'
          ? 'down'
          : 'neutral';
    items.push({
      label,
      value,
      change: asNonEmptyString(obj.change) ?? asNonEmptyString(obj.delta),
      trend,
    });
  }
  return items.length > 0 ? items : null;
}

function parseStructuredFence(language: string, code: string): AiResponseBlock | null {
  const lang = language.trim().toLowerCase();
  if (!lang) return null;

  if (lang === 'product' || lang === 'products') {
    const parsed = safeParseJson(code);
    const items = parsed ? parseProductsPayload(parsed) : null;
    return items ? { type: 'products', items } : null;
  }
  if (lang === 'button' || lang === 'buttons' || lang === 'action' || lang === 'actions') {
    const parsed = safeParseJson(code);
    const items = parsed ? parseButtonsPayload(parsed) : null;
    return items ? { type: 'buttons', items } : null;
  }
  if (lang === 'chart' || lang === 'graph') {
    const parsed = safeParseJson(code);
    const chart = parsed ? parseChartPayload(parsed) : null;
    return chart ? { type: 'chart', chart } : null;
  }
  if (lang === 'map' || lang === 'location') {
    const parsed = safeParseJson(code);
    const map = parsed ? parseMapPayload(parsed) : null;
    return map ? { type: 'map', map } : null;
  }
  if (lang === 'accordion' || lang === 'expandable' || lang === 'details') {
    const parsed = safeParseJson(code);
    const items = parsed ? parseExpandablePayload(parsed) : null;
    return items ? { type: 'expandable', items } : null;
  }
  if (lang === 'callout' || lang === 'alert') {
    const parsed = safeParseJson(code);
    const callout = parsed ? parseCalloutPayload(parsed) : null;
    return callout ? { type: 'callout', callout } : null;
  }
  if (lang === 'stats' || lang === 'metrics' || lang === 'kpi') {
    const parsed = safeParseJson(code);
    const items = parsed ? parseStatsPayload(parsed) : null;
    return items ? { type: 'stats', items } : null;
  }
  return null;
}

/** Detect Google Maps / Apple Maps URLs so they render as rich map preview cards. */
function tryParseMapUrl(url: string, label?: string): AiMapData | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname;
    const isGoogleMaps =
      host === 'maps.google.com' ||
      host === 'maps.app.goo.gl' ||
      (host.startsWith('google.') && path.startsWith('/maps'));
    const isAppleMaps = host === 'maps.apple.com';

    if (!isGoogleMaps && !isAppleMaps) return null;

    let lat: number | undefined;
    let lng: number | undefined;

    const atMatch = url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (atMatch) {
      lat = Number(atMatch[1]);
      lng = Number(atMatch[2]);
    } else {
      const ll = parsed.searchParams.get('ll') ?? parsed.searchParams.get('q') ?? parsed.searchParams.get('query');
      const coordMatch = ll?.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
      if (coordMatch) {
        lat = Number(coordMatch[1]);
        lng = Number(coordMatch[2]);
      }
    }

    const qParam =
      parsed.searchParams.get('q') ??
      parsed.searchParams.get('query') ??
      parsed.searchParams.get('address');
    const placeMatch = path.match(/\/maps\/place\/([^/]+)/);
    const placeName = placeMatch ? decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')) : undefined;
    const title = label?.trim() || placeName || (qParam && !/^-?\d/.test(qParam) ? qParam : undefined) || 'View on Map';

    return {
      title,
      address: qParam && qParam !== title && !/^-?\d/.test(qParam) ? qParam : undefined,
      lat: lat != null && Number.isFinite(lat) ? lat : undefined,
      lng: lng != null && Number.isFinite(lng) ? lng : undefined,
      url,
      category: isAppleMaps ? 'Apple Maps' : 'Google Maps',
    };
  } catch {
    return null;
  }
}

function appendInlineBlocks(
  segments: AiResponseBlock[],
  text: string,
  options?: ParseAiResponseSegmentsOptions,
): void {
  const inlineSegments = parseAiResponseSegments(text, options);
  for (const segment of inlineSegments) {
    if (segment.type === 'text') {
      if (segment.text) segments.push({ type: 'text', text: segment.text });
      continue;
    }
    if (segment.type === 'image') {
      segments.push({ type: 'image', url: segment.url, alt: segment.alt });
      continue;
    }
    if (segment.type === 'video') {
      segments.push({ type: 'video', url: segment.url, label: segment.label });
      continue;
    }
    const mapFromLink = tryParseMapUrl(segment.url, segment.label);
    if (mapFromLink) {
      segments.push({ type: 'map', map: mapFromLink });
      continue;
    }
    segments.push({ type: 'link', url: segment.url, label: segment.label });
  }
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/;

function parseTableSeparator(line: string): AiTableAlignment[] | null {
  if (!line.includes('|') && !line.trim().startsWith('-')) return null;
  const cells = splitTableRow(line);
  if (cells.length < 2) return null;
  const alignments: AiTableAlignment[] = [];
  for (const cell of cells) {
    const clean = cell.replace(/\s+/g, '');
    if (!TABLE_SEP_CELL_RE.test(clean)) return null;
    if (clean.startsWith(':') && clean.endsWith(':')) alignments.push('center');
    else if (clean.endsWith(':')) alignments.push('right');
    else alignments.push('left');
  }
  return alignments;
}

const CHECKLIST_LINE_RE = /^\s*(?:[-*•])\s+\[([ xX])\]\s+(.+)$/;
const CALLOUT_OPEN_RE =
  /^\s*(?:>\s*)?\[!(NOTE|TIP|PROTIP|PRO-TIP|SUCCESS|WARNING|WARN|ALERT|IMPORTANT|HIGHLIGHT|TAKEAWAY|SUMMARY|KEY|CAUTION|DANGER|ERROR|INFO)\]:?\s*(.*)$/i;
const DETAILS_BLOCK_RE = /<details(\s+open)?\s*>\s*<summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/i;

function parseStructuralProse(
  blocks: AiResponseBlock[],
  prose: string,
  options?: ParseAiResponseSegmentsOptions,
): void {
  if (!prose) return;

  // First extract HTML <details><summary>...</summary>...</details> expandable sections
  let remaining = prose;
  while (remaining.length > 0) {
    const detailsMatch = remaining.match(DETAILS_BLOCK_RE);
    if (!detailsMatch || detailsMatch.index == null) {
      parseLineStructures(blocks, remaining, options);
      break;
    }
    if (detailsMatch.index > 0) {
      parseLineStructures(blocks, remaining.slice(0, detailsMatch.index), options);
    }
    const defaultOpen = Boolean(detailsMatch[1]);
    const title = detailsMatch[2].replace(/<[^>]+>/g, '').trim() || 'Details';
    const content = detailsMatch[3].trim();
    if (content) {
      blocks.push({
        type: 'expandable',
        items: [{ title, content, defaultOpen }],
      });
    }
    remaining = remaining.slice(detailsMatch.index + detailsMatch[0].length);
  }
}

function parseLineStructures(
  blocks: AiResponseBlock[],
  text: string,
  options?: ParseAiResponseSegmentsOptions,
): void {
  if (!text) return;
  const lines = text.split('\n');
  let buffer: string[] = [];

  const flushBuffer = () => {
    if (buffer.length === 0) return;
    const joined = buffer.join('\n');
    buffer = [];
    if (joined) appendInlineBlocks(blocks, joined, options);
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].replace(/\r$/, '');

    // 1. Markdown table detection: header line + separator line + >=1 data row
    if (i + 1 < lines.length && line.includes('|')) {
      const nextLine = lines[i + 1].replace(/\r$/, '');
      const alignments = parseTableSeparator(nextLine);
      if (alignments) {
        const headers = splitTableRow(line);
        if (headers.length >= 2) {
          flushBuffer();
          const rows: string[][] = [];
          let j = i + 2;
          while (j < lines.length) {
            const rowLine = lines[j].replace(/\r$/, '');
            if (!rowLine.trim() || !rowLine.includes('|')) break;
            const cells = splitTableRow(rowLine);
            if (cells.length === 0) break;
            // Normalize row width to match header count
            const normalized = headers.map((_, colIdx) => cells[colIdx] ?? '');
            rows.push(normalized);
            j += 1;
          }
          if (rows.length > 0) {
            blocks.push({
              type: 'table',
              table: {
                headers,
                alignments: headers.map((_, colIdx) => alignments[colIdx] ?? 'left'),
                rows,
              },
            });
            i = j;
            continue;
          }
        }
      }
    }

    // 2. GitHub-style callout block: > [!TIP] / > [!NOTE] / > [!WARNING] ...
    const calloutMatch = line.match(CALLOUT_OPEN_RE);
    if (calloutMatch) {
      flushBuffer();
      const tone = normalizeCalloutTone(calloutMatch[1]);
      const inlineRest = calloutMatch[2]?.trim() || '';
      const bodyLines: string[] = [];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j].replace(/\r$/, '');
        const quoteMatch = nextLine.match(/^\s*>\s?(.*)$/);
        if (quoteMatch) {
          bodyLines.push(quoteMatch[1]);
          j += 1;
          continue;
        }
        // If AI forgot `>` on continuation lines right under a `> [!TIP]` header with empty body so far:
        if (bodyLines.length === 0 && !inlineRest && nextLine.trim() && !nextLine.match(CALLOUT_OPEN_RE)) {
          bodyLines.push(nextLine.trim());
          j += 1;
          while (j < lines.length) {
            const cont = lines[j].replace(/\r$/, '');
            if (!cont.trim() || cont.trim().startsWith('#') || cont.includes('|')) break;
            bodyLines.push(cont.trim());
            j += 1;
          }
          break;
        }
        break;
      }
      const bodyText = bodyLines.join('\n').trim();
      const content = bodyText || inlineRest;
      if (content) {
        blocks.push({
          type: 'callout',
          callout: {
            tone,
            title: bodyText && inlineRest ? inlineRest : undefined,
            content,
          },
        });
        i = j;
        continue;
      }
    }

    // 3. Interactive checklist block: consecutive `- [ ]` / `- [x]` items
    const checklistMatch = line.match(CHECKLIST_LINE_RE);
    if (checklistMatch) {
      flushBuffer();
      const items: AiChecklistItem[] = [];
      let j = i;
      while (j < lines.length) {
        const m = lines[j].replace(/\r$/, '').match(CHECKLIST_LINE_RE);
        if (!m) break;
        items.push({
          checked: m[1].toLowerCase() === 'x',
          text: m[2].trim(),
        });
        j += 1;
      }
      if (items.length > 0) {
        blocks.push({ type: 'checklist', items });
        i = j;
        continue;
      }
    }

    buffer.push(line);
    i += 1;
  }

  flushBuffer();
}

/**
 * Split AI reply into rich dynamic blocks: prose, headings/lists, tables, code, images,
 * videos, links, products, interactive buttons, charts, maps, expandable sections, callouts,
 * stats, and interactive checklists.
 */
export function parseAiResponseBlocks(
  source: string,
  options?: ParseAiResponseSegmentsOptions,
): AiResponseBlock[] {
  if (!source) return [{ type: 'text', text: '' }];

  const blocks: AiResponseBlock[] = [];
  let cursor = 0;

  while (cursor < source.length) {
    const fence = nextCodeFence(source, cursor);
    if (!fence) {
      parseStructuralProse(blocks, source.slice(cursor), options);
      break;
    }

    if (fence.openIndex > cursor) {
      parseStructuralProse(blocks, source.slice(cursor, fence.openIndex), options);
    }

    if (fence.code.trim()) {
      const structured = parseStructuredFence(fence.language, fence.code);
      if (structured) {
        blocks.push(structured);
      } else {
        blocks.push({
          type: 'code',
          code: fence.code,
          language: fence.language || undefined,
        });
      }
    }

    cursor = fence.closeEnd;
  }

  return blocks.length > 0 ? blocks : [{ type: 'text', text: source }];
}

export function aiResponseHasCodeBlocks(source: string): boolean {
  return parseAiResponseBlocks(source).some((block) => block.type === 'code');
}

export function aiResponseHasRichMedia(source: string): boolean {
  return parseAiResponseBlocks(source).some(
    (block) => block.type !== 'text' && block.type !== 'link',
  );
}
