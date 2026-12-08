import prompts, { type PromptObject } from 'prompts';

export interface AskOrDefaultOptions<T> {
  fallback: T;
  flagHint: string;
  displayValue?: string;
  yes: boolean;
  isTTY?: boolean;
  isCI?: boolean;
  log?: (message: string) => void;
  onCancel: () => Promise<never> | never;
}

export function isCiEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = env.CI?.trim().toLowerCase();
  return Boolean(value && value !== 'false' && value !== '0');
}

export async function askOrDefault<T>(
  question: PromptObject<string>,
  options: AskOrDefaultOptions<T>
): Promise<T> {
  const isTTY = options.isTTY ?? Boolean(process.stdin.isTTY);
  const isCI = options.isCI ?? isCiEnvironment();
  const log = options.log ?? console.log;

  if (options.yes || !isTTY || isCI) {
    const display = options.displayValue ?? String(options.fallback);
    let reason: string;
    if (options.yes) {
      reason = `No ${options.flagHint} given (--yes), using ${display}`;
    } else if (!isTTY) {
      reason = `No ${options.flagHint} given and no interactive terminal detected, using ${display}`;
    } else {
      reason = `No ${options.flagHint} given and CI environment detected, using ${display}`;
    }
    log(reason);
    return options.fallback;
  }

  const res = await prompts(question);
  const fieldName = typeof question.name === 'string' ? question.name : '';
  if (!Object.hasOwn(res, fieldName)) {
    return await options.onCancel();
  }
  return res[fieldName] as T;
}
