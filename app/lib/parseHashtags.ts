/** Matches server-side extraction in migration `026_post_hashtags_search.sql`. */
export const QUESTION_HASHTAG_SOURCE = '#([A-Za-z0-9_]{1,50})';

export type QuestionTextSegment =
  | { kind: 'text'; value: string }
  | { kind: 'tag'; display: string; tag: string };

export function parseQuestionTextSegments(input: string): QuestionTextSegment[] {
  const segments: QuestionTextSegment[] = [];
  const re = new RegExp(QUESTION_HASHTAG_SOURCE, 'g');
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(input)) !== null) {
    if (m.index > last) {
      segments.push({ kind: 'text', value: input.slice(last, m.index) });
    }
    segments.push({ kind: 'tag', display: m[0], tag: m[1] });
    last = m.index + m[0].length;
  }
  if (last < input.length) {
    segments.push({ kind: 'text', value: input.slice(last) });
  }
  if (segments.length === 0) {
    segments.push({ kind: 'text', value: input });
  }
  return mergeAdjacentTextParts(segments);
}

function mergeAdjacentTextParts(segments: QuestionTextSegment[]): QuestionTextSegment[] {
  const out: QuestionTextSegment[] = [];
  for (const seg of segments) {
    if (seg.kind === 'text' && seg.value === '') continue;
    const last = out[out.length - 1];
    if (seg.kind === 'text' && last?.kind === 'text') {
      last.value += seg.value;
    } else {
      out.push({ ...seg });
    }
  }
  return out.length > 0 ? out : [{ kind: 'text', value: '' }];
}
