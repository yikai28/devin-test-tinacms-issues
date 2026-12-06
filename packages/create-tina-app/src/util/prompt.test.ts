import prompts from 'prompts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askOrDefault, isCiEnvironment } from './prompt';

vi.mock('prompts', () => ({ default: vi.fn() }));

describe('isCiEnvironment', () => {
  it.each(['true', '1', 'yes'])('returns true when CI=%j', (ciValue) => {
    expect(isCiEnvironment({ CI: ciValue })).toBe(true);
  });

  it.each([undefined, '', 'false', '0', 'FALSE'])(
    'returns false when CI=%j',
    (ciValue) => {
      expect(isCiEnvironment({ CI: ciValue })).toBe(false);
    }
  );
});

describe('askOrDefault', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('skips prompts and returns fallback when yes is true, even on a TTY', async () => {
    const log = vi.fn();
    const onCancel = vi.fn();

    const result = await askOrDefault(
      {
        name: 'packageManager',
        type: 'select',
        message: 'Which package manager would you like to use?',
      },
      {
        fallback: 'pnpm',
        flagHint: '--pkg-manager',
        displayValue: 'pnpm',
        yes: true,
        isTTY: true,
        isCI: false,
        log,
        onCancel,
      }
    );

    expect(result).toBe('pnpm');
    expect(prompts).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('--pkg-manager');
    expect(log.mock.calls[0][0]).toContain('--yes');
    expect(log.mock.calls[0][0]).toContain('pnpm');
  });

  it('skips prompts and logs a readable line when stdin is not a TTY', async () => {
    const log = vi.fn();
    const onCancel = vi.fn();

    const result = await askOrDefault(
      {
        name: 'template',
        type: 'select',
        message: 'What starter code would you like to use?',
      },
      {
        fallback: 'tina-astro-starter',
        flagHint: '--template',
        displayValue: '⭐ Astro Starter',
        yes: false,
        isTTY: false,
        isCI: false,
        log,
        onCancel,
      }
    );

    expect(result).toBe('tina-astro-starter');
    expect(prompts).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('--template');
    expect(log.mock.calls[0][0]).toContain('no interactive terminal detected');
    expect(log.mock.calls[0][0]).toContain('Astro Starter');
  });

  it('skips prompts and logs a readable line when CI environment is detected', async () => {
    const log = vi.fn();
    const onCancel = vi.fn();

    const result = await askOrDefault(
      {
        name: 'name',
        type: 'text',
        message: 'What is your project named?',
      },
      {
        fallback: 'my-tina-app',
        flagHint: 'project name',
        displayValue: 'my-tina-app',
        yes: false,
        isTTY: true,
        isCI: true,
        log,
        onCancel,
      }
    );

    expect(result).toBe('my-tina-app');
    expect(prompts).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toContain('project name');
    expect(log.mock.calls[0][0]).toContain('CI environment detected');
    expect(log.mock.calls[0][0]).toContain('my-tina-app');
  });

  it('calls prompts and returns user selection on an interactive TTY without --yes', async () => {
    const log = vi.fn();
    const onCancel = vi.fn();
    vi.mocked(prompts).mockResolvedValue({ packageManager: 'npm' });

    const question = {
      name: 'packageManager',
      type: 'select' as const,
      message: 'Which package manager would you like to use?',
    };

    const result = await askOrDefault(question, {
      fallback: 'pnpm',
      flagHint: '--pkg-manager',
      displayValue: 'pnpm',
      yes: false,
      isTTY: true,
      isCI: false,
      log,
      onCancel,
    });

    expect(result).toBe('npm');
    expect(prompts).toHaveBeenCalledTimes(1);
    expect(prompts).toHaveBeenCalledWith(question);
    expect(log).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('invokes onCancel when interactive prompt is cancelled by the user', async () => {
    const log = vi.fn();
    const cancelError = new Error('cancelled');
    const onCancel = vi.fn().mockRejectedValue(cancelError);
    vi.mocked(prompts).mockResolvedValue({});

    await expect(
      askOrDefault(
        {
          name: 'name',
          type: 'text',
          message: 'What is your project named?',
        },
        {
          fallback: 'my-tina-app',
          flagHint: 'project name',
          displayValue: 'my-tina-app',
          yes: false,
          isTTY: true,
          isCI: false,
          log,
          onCancel,
        }
      )
    ).rejects.toThrow('cancelled');

    expect(prompts).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalled();
  });
});
