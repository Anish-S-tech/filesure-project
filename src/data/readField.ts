import type { z } from 'zod'
import type { DataIssue, Field, SourceRef } from '../types/report'
import { createIssue, isIssueCode } from './issues'

interface FieldContext {
  source: SourceRef | null
  /** Collects problems found while reading. */
  issues: DataIssue[]
}

/** Validates one value on its own, so a bad field never affects its neighbors. */
export function readField<T>(
  raw: unknown,
  path: string,
  schema: z.ZodType<T>,
  context: FieldContext,
  { required = true } = {},
): Field<T> {
  if (raw === undefined || raw === null) {
    if (required) context.issues.push(createIssue('missing-field', path, context.source))
    return { status: 'missing', path, raw }
  }

  const result = schema.safeParse(raw)
  if (result.success) return { status: 'valid', path, raw, value: result.data }

  const reported = result.error.issues[0]?.message ?? ''
  const code = isIssueCode(reported) ? reported : 'wrong-type'
  context.issues.push(createIssue(code, path, context.source))
  return { status: 'invalid', path, raw, code }
}
