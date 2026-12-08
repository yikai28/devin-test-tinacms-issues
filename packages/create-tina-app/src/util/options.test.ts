import { describe, expect, it } from 'vitest';
import { createProgram, extractOptions } from './options';

describe('extractOptions', () => {
  it('parses --yes flag', () => {
    const opts = extractOptions(['node', 'create-tina-app', '--yes']);
    expect(opts.yes).toBe(true);
  });

  it('parses -y shorthand flag', () => {
    const opts = extractOptions(['node', 'create-tina-app', '-y']);
    expect(opts.yes).toBe(true);
  });

  it('leaves yes unset when flag is omitted', () => {
    const opts = extractOptions(['node', 'create-tina-app']);
    expect(opts.yes).toBeFalsy();
  });

  it('preserves explicit flags and positional project name when combined with --yes', () => {
    const opts = extractOptions([
      'node',
      'create-tina-app',
      'custom-app',
      '--yes',
      '--pkg-manager',
      'npm',
      '--template',
      'tina-nextjs-starter',
      '--theme',
      'tina',
      '--noTelemetry',
    ]);

    expect(opts.yes).toBe(true);
    expect(opts.projectName).toBe('custom-app');
    expect(opts.pkgManager).toBe('npm');
    expect(opts.template).toBe('tina-nextjs-starter');
    expect(opts.theme).toBe('tina');
    expect(opts.noTelemetry).toBe(true);
  });

  it('documents -y, --yes in --help output', () => {
    const helpText = createProgram().helpInformation();
    expect(helpText).toContain('-y, --yes');
  });
});
