import { createRequire } from 'node:module';
import path from 'node:path';
import { exit } from 'node:process';
import { PostHog } from 'posthog-node';
import { osInfo as getOsSystemInfo } from 'systeminformation';
import {
  DEFAULT_TEMPLATE,
  downloadTemplate,
  TEMPLATES,
  Template,
} from './templates';
import { THEMES } from './themes';
import * as ascii from './util/asciiArt';
import { checkPackageExists } from './util/checkPkgManagers';
import fetchPostHogConfig from './util/fetchPosthogConfig';
import {
  isWriteable,
  removeForeignLockFiles,
  setupProjectDirectory,
  updateProjectPackageName,
  updateProjectPackageVersion,
  updateTelemetryConfig,
  updateThemeSettings,
} from './util/fileUtil';
import { initializeGit, makeFirstCommit } from './util/git';
import { install } from './util/install';
import validate from './util/isNpm';
import { extractOptions } from './util/options';
import { type PackageManager, PKG_MANAGERS } from './util/packageManagers';
import {
  CreateTinaAppFinishedEvent,
  CreateTinaAppStartedEvent,
  ERROR_CODES,
  generateSessionId,
  getAnonymousUserId,
  postHogCapture,
  postHogCaptureError,
  TRACKING_STEPS,
} from './util/posthog';
import { preRunChecks } from './util/preRunChecks';
import { askOrDefault } from './util/prompt';
import { box, TextStyles, TextStylesBold } from './util/textstyles';

const DISCORD_SUPPORT_URL = 'https://discord.com/invite/zumN63Ybpf';
const FAQ_URL = 'https://tina.io/docs/faq';
// Truncate the install activity line so the spinner stays on a single row.
const MAX_ACTIVITY_LINE = 56;

let posthogClient: PostHog | null = null;
async function initializePostHog(
  configEndpoint?: string,
  disableGeoip?: boolean
): Promise<PostHog | null> {
  let apiKey: string | undefined;
  let endpoint: string | undefined;

  if (configEndpoint) {
    const config = await fetchPostHogConfig(configEndpoint);
    apiKey = config.POSTHOG_API_KEY;
    endpoint = config.POSTHOG_ENDPOINT;
  }

  if (!apiKey) {
    console.warn(
      'PostHog API key not found. PostHog tracking will be disabled.'
    );
    return null;
  }

  return new PostHog(apiKey, {
    host: endpoint,
    disableGeoip: disableGeoip ?? true,
  });
}

// Formats a template into a prompts choice object with description and features
function formatTemplateChoice(template: Template) {
  let description = template.description || '';

  if (template.features && template.features.length > 0) {
    const featuresText = template.features
      .map((feature) => `  ${feature.description} ${feature.name}`)
      .join('\n');
    description = `${description}\n\nFeatures:\n${featuresText}`;
  }

  return {
    title: template.title,
    value: template.value,
    description: description,
  };
}

export async function run() {
  // Dynamic import for ora to handle ES module compatibility
  const ora = (await import('ora')).default;
  let packageManagerInstallationHadError = false;

  // Generate telemetry identifiers for this session
  const sessionId = generateSessionId();
  const userId = await getAnonymousUserId();

  if (process.stdout.columns >= 60) {
    console.log(TextStyles.tinaOrange(`${ascii.llama}`));
    console.log(TextStyles.tinaOrange(`${ascii.tinaCms}`));
  } else {
    console.log(TextStyles.tinaOrange(`🦙 TinaCMS`));
  }
  const require = createRequire(import.meta.url);
  const version = require('../package.json').version;
  console.log(`NPM Package: create-tina-app v${version}`);
  const opts = extractOptions(process.argv);

  // check which package managers are installed
  const installedPkgManagers = [];
  for (const pkg_manager of PKG_MANAGERS) {
    if (await checkPackageExists(pkg_manager)) {
      installedPkgManagers.push(pkg_manager);
    }
  }

  const telemetryData = {};

  if (!opts.noTelemetry) {
    console.log(`\n${TextStylesBold.bold('Telemetry Notice')}`);
    console.log(
      'To help the TinaCMS team improve the developer experience, create-tina-app collects anonymous usage statistics. No personal or project-specific code is ever collected. Opt out at any time by passing the --noTelemetry flag.\n'
    );

    posthogClient = await initializePostHog(
      'https://identity-v2.tinajs.io/v2/posthog-token',
      false
    );

    // add os info
    const osInfo = await getOsSystemInfo();
    telemetryData['os-platform'] = osInfo.platform;
    telemetryData['os-distro'] = osInfo.distro;
    telemetryData['os-release'] = osInfo.release;

    // add node version
    telemetryData['node-version'] = process.version;

    // add package manager versions
    for (const pkgManager of PKG_MANAGERS) {
      telemetryData[`${pkgManager}-installed`] =
        installedPkgManagers.includes(pkgManager);
    }

    // capture params as telemetry data
    if (opts.template) {
      telemetryData['template'] = opts.template;
    }
    if (opts.pkgManager) {
      telemetryData['package-manager'] = opts.pkgManager;
    }
  }

  const spinner = ora();
  preRunChecks(spinner);

  // Surface a fatal failure: show the message with a support link, record
  // telemetry, then exit. Centralizes the support pointer so it lives in one place.
  const fatalExit = async (
    message: string,
    error: Error,
    context: Parameters<typeof postHogCaptureError>[4]
  ): Promise<never> => {
    spinner.fail(
      `${message}\n\nNeed more help? Reach out to the TinaCMS community at ${TextStyles.link(
        DISCORD_SUPPORT_URL
      )}`
    );
    postHogCaptureError(posthogClient, userId, sessionId, error, context);
    if (posthogClient) await posthogClient.shutdown();
    exit(1);
  };

  // posthog client should only be initialized once telemetry is confirmed to be enabled, if null then telemetry cannot be sent
  postHogCapture(
    posthogClient,
    userId,
    sessionId,
    CreateTinaAppStartedEvent,
    telemetryData
  );

  let template: Template = null;
  if (opts.template) {
    template = TEMPLATES.find((_template) => _template.value === opts.template);
    if (!template) {
      await fatalExit(
        `The provided template '${
          opts.template
        }' is invalid. Please provide one of the following: ${TEMPLATES.map(
          (x) => x.value
        )}`,
        new Error(`Invalid template: ${opts.template}`),
        {
          errorCode: ERROR_CODES.ERR_VAL_INVALID_TEMPLATE,
          errorCategory: 'validation',
          step: TRACKING_STEPS.TEMPLATE_SELECT,
          fatal: true,
          additionalProperties: { ...telemetryData },
        }
      );
    }
  }

  let pkgManager = opts.pkgManager;
  if (pkgManager) {
    if (!PKG_MANAGERS.find((_pkgManager) => _pkgManager === pkgManager)) {
      await fatalExit(
        `The provided package manager '${opts.pkgManager}' is not supported. Please provide one of the following: ${PKG_MANAGERS}`,
        new Error(`Invalid package manager: ${opts.pkgManager}`),
        {
          errorCode: ERROR_CODES.ERR_VAL_INVALID_PKG_MANAGER,
          errorCategory: 'validation',
          step: TRACKING_STEPS.PKG_MANAGER_SELECT,
          fatal: true,
          additionalProperties: { ...telemetryData },
        }
      );
    }
  }

  const cancelPrompt = async (
    message: string,
    errorCode: (typeof ERROR_CODES)[keyof typeof ERROR_CODES],
    step: (typeof TRACKING_STEPS)[keyof typeof TRACKING_STEPS],
    additionalProperties: Record<string, unknown> = telemetryData
  ): Promise<never> => {
    postHogCaptureError(posthogClient, userId, sessionId, new Error(message), {
      errorCode,
      errorCategory: 'user-cancellation',
      step,
      fatal: true,
      additionalProperties,
    });
    if (posthogClient) await posthogClient.shutdown();
    exit(1);
  };

  const skipPrompts = Boolean(opts.yes);

  if (!pkgManager) {
    if (installedPkgManagers.length === 0) {
      await fatalExit(
        `You have no supported package managers installed. Please install one of the following: ${PKG_MANAGERS}`,
        new Error('No supported package managers installed'),
        {
          errorCode: ERROR_CODES.ERR_VAL_NO_PKG_MANAGERS,
          errorCategory: 'validation',
          step: TRACKING_STEPS.PRE_RUN_CHECKS,
          fatal: true,
          additionalProperties: telemetryData,
        }
      );
    }

    const defaultPkgManager = installedPkgManagers.includes('pnpm')
      ? 'pnpm'
      : installedPkgManagers[0];

    pkgManager = await askOrDefault<string>(
      {
        message: 'Which package manager would you like to use?',
        name: 'packageManager',
        type: 'select',
        initial: Math.max(0, installedPkgManagers.indexOf('pnpm')),
        choices: installedPkgManagers.map((manager) => {
          return {
            title: manager === 'pnpm' ? 'pnpm (recommended)' : manager,
            value: manager,
          };
        }),
      },
      {
        fallback: defaultPkgManager,
        flagHint: '--pkg-manager',
        displayValue: defaultPkgManager,
        yes: skipPrompts,
        onCancel: () =>
          cancelPrompt(
            'User cancelled package manager selection',
            ERROR_CODES.ERR_CANCEL_PKG_MANAGER_PROMPT,
            TRACKING_STEPS.PKG_MANAGER_SELECT
          ),
      }
    );
  }
  telemetryData['package-manager'] = pkgManager;

  let projectName = opts.projectName;
  if (!projectName) {
    projectName = await askOrDefault<string>(
      {
        name: 'name',
        type: 'text',
        message: 'What is your project named?',
        initial: 'my-tina-app',
        validate: (name) => {
          const { message, isError } = validate(
            path.basename(path.resolve(name))
          );
          if (isError) return `Invalid project name: ${message}`;
          return true;
        },
      },
      {
        fallback: 'my-tina-app',
        flagHint: 'project name',
        displayValue: 'my-tina-app',
        yes: skipPrompts,
        onCancel: () =>
          cancelPrompt(
            'User cancelled project name input',
            ERROR_CODES.ERR_CANCEL_PROJECT_NAME_PROMPT,
            TRACKING_STEPS.PROJECT_NAME_INPUT
          ),
      }
    );
  }

  if (!template) {
    const templateValue = await askOrDefault<string>(
      {
        name: 'template',
        type: 'select',
        message: 'What starter code would you like to use?',
        choices: TEMPLATES.map(formatTemplateChoice),
        initial: TEMPLATES.indexOf(DEFAULT_TEMPLATE),
      },
      {
        fallback: DEFAULT_TEMPLATE.value,
        flagHint: '--template',
        displayValue: DEFAULT_TEMPLATE.title,
        yes: skipPrompts,
        onCancel: () =>
          cancelPrompt(
            'User cancelled template selection',
            ERROR_CODES.ERR_CANCEL_TEMPLATE_PROMPT,
            TRACKING_STEPS.TEMPLATE_SELECT
          ),
      }
    );
    template = TEMPLATES.find((_template) => _template.value === templateValue);
  }
  telemetryData['template'] = template.value;

  let themeChoice: string | undefined;
  if (template.value === 'tina-docs') {
    if (opts.theme) {
      const validThemes = THEMES.map((t) => t.value);
      if (!validThemes.includes(opts.theme)) {
        await fatalExit(
          `Invalid theme "${opts.theme}". Valid options are: ${validThemes.join(', ')}`,
          new Error(`Invalid theme: ${opts.theme}`),
          {
            errorCode: ERROR_CODES.ERR_VAL_INVALID_THEME,
            errorCategory: 'validation',
            step: TRACKING_STEPS.THEME_SELECT,
            fatal: true,
            additionalProperties: {
              ...telemetryData,
              template: template.value,
            },
          }
        );
      }
      themeChoice = opts.theme;
    } else {
      const defaultTheme = THEMES[0];
      themeChoice = await askOrDefault<string>(
        {
          name: 'theme',
          type: 'select',
          message: 'What theme would you like to use?',
          choices: THEMES,
        },
        {
          fallback: defaultTheme.value,
          flagHint: '--theme',
          displayValue: defaultTheme.title,
          yes: skipPrompts,
          onCancel: () =>
            cancelPrompt(
              'User cancelled theme selection',
              ERROR_CODES.ERR_CANCEL_THEME_PROMPT,
              TRACKING_STEPS.THEME_SELECT,
              {
                ...telemetryData,
                template: template.value,
              }
            ),
        }
      );
    }
  }

  const rootDir = path.join(process.cwd(), projectName);
  if (!(await isWriteable(path.dirname(rootDir)))) {
    await fatalExit(
      'The application path is not writable, please check folder permissions and try again. It is likely you do not have write permissions for this folder.',
      new Error('Directory not writable'),
      {
        errorCode: ERROR_CODES.ERR_FS_NOT_WRITABLE,
        errorCategory: 'filesystem',
        step: TRACKING_STEPS.DIRECTORY_SETUP,
        fatal: true,
        additionalProperties: { ...telemetryData },
      }
    );
  }

  let appName: string;
  try {
    appName = await setupProjectDirectory(rootDir);
    telemetryData['app-name'] = appName;
  } catch (err) {
    const error = err as Error;
    await fatalExit(error.message, error, {
      errorCode: ERROR_CODES.ERR_FS_MKDIR_FAILED,
      errorCategory: 'filesystem',
      step: TRACKING_STEPS.DIRECTORY_SETUP,
      fatal: true,
      additionalProperties: { ...telemetryData },
    });
  }

  try {
    if (themeChoice) {
      telemetryData['theme'] = themeChoice;
      // Add selected theme to content/settings/config.json
      await updateThemeSettings(rootDir, themeChoice);
    }

    spinner.start('Downloading template...');
    await downloadTemplate(template, rootDir, spinner);
    await removeForeignLockFiles(rootDir, pkgManager as PackageManager);
    spinner.succeed();

    spinner.start('Updating project metadata...');
    updateProjectPackageName(rootDir, projectName);
    updateProjectPackageVersion(rootDir, '0.0.1');

    // If user opted out of telemetry, set it in the tina config
    if (opts.noTelemetry) {
      await updateTelemetryConfig(rootDir, 'disabled');
    }
    spinner.succeed();
  } catch (err) {
    const error = err as Error;
    await fatalExit(`Failed to download template: ${error.message}`, error, {
      errorCode: ERROR_CODES.ERR_TPL_DOWNLOAD_FAILED,
      errorCategory: 'template',
      step: TRACKING_STEPS.DOWNLOADING_TEMPLATE,
      fatal: true,
      additionalProperties: { ...telemetryData },
    });
  }

  spinner.start('Installing packages.');
  try {
    // Reflect the package manager's latest line on the spinner as live activity.
    await install(pkgManager as PackageManager, opts.verbose, (line) => {
      const text =
        line.length > MAX_ACTIVITY_LINE
          ? `${line.slice(0, MAX_ACTIVITY_LINE - 1)}…`
          : line;
      spinner.text = `Installing packages, ${text}`;
    });
    spinner.succeed('Installing packages.');
  } catch (err) {
    const error = err instanceof Error ? err : new Error(String(err));
    const reason = error.message || String(err);
    spinner.fail(`Failed to install packages: ${reason}`);
    console.log(
      `\n${box([
        `${TextStyles.bold('Stuck?')} Check the TinaCMS FAQ for common install issues:`,
        TextStyles.link(FAQ_URL),
      ])}\n`
    );
    packageManagerInstallationHadError = true;
    postHogCaptureError(posthogClient, userId, sessionId, error, {
      errorCode: ERROR_CODES.ERR_INSTALL_PKG_MANAGER_FAILED,
      errorCategory: 'installation',
      step: TRACKING_STEPS.INSTALLING_PACKAGES,
      fatal: false,
      additionalProperties: { ...telemetryData },
    });
  }

  spinner.start('Initializing git repository.');
  try {
    if (initializeGit(spinner)) {
      makeFirstCommit(rootDir);
      spinner.succeed();
    }
  } catch (err) {
    const error = err as Error;
    spinner.fail('Failed to initialize Git repository, skipping.');
    postHogCaptureError(posthogClient, userId, sessionId, error, {
      errorCode: ERROR_CODES.ERR_GIT_INIT_FAILED,
      errorCategory: 'git',
      step: TRACKING_STEPS.GIT_INIT,
      fatal: false,
      additionalProperties: { ...telemetryData },
    });
  }

  postHogCapture(
    posthogClient,
    userId,
    sessionId,
    CreateTinaAppFinishedEvent,
    telemetryData
  );
  spinner.succeed(`Created ${TextStyles.tinaOrange(appName)}\n`);

  if (template.value === 'tina-hugo-starter') {
    spinner.warn(
      `Hugo is required for this starter. Install it via ${TextStyles.link(
        'https://gohugo.io/installation/'
      )}\n`
    );
  }

  const padCommand = (cmd: string, width = 20) =>
    TextStyles.cmd(cmd) + ' '.repeat(Math.max(0, width - cmd.length));

  spinner.info(`${TextStyles.bold('To get started:')}

  ${padCommand(`cd ${appName}`)}# move into your project directory${
    packageManagerInstallationHadError
      ? `
  ${padCommand(`${pkgManager} install`)}# install dependencies`
      : ''
  }
  ${padCommand(
    `${pkgManager} run dev`
  )}# start the dev server ${TextStyles.link(template.devUrl)}
  ${padCommand(`${pkgManager} run build`)}# build the app for production
`);

  console.log('Next steps:');
  console.log(
    `  • 📝 Edit some content: ${TextStyles.link(
      'https://tina.io/docs/r/using-tina-editor'
    )}`
  );
  console.log(
    `  • 📖 Learn the basics: ${TextStyles.link(
      'https://tina.io/docs/r/content-modelling-collections'
    )}`
  );
  console.log(
    `  • 🖌️ Extend Tina with custom field components: ${TextStyles.link(
      'https://tina.io/docs/r/custom-fields-react'
    )}`
  );
  console.log(
    `  • 🚀 Deploy to Production: ${TextStyles.link(
      'https://tina.io/docs/r/what-is-tinacloud'
    )}`
  );
  console.log(
    `  • 💬 Reach out for support: ${TextStyles.link(DISCORD_SUPPORT_URL)}`
  );
}

run()
  .catch(async (error) => {
    if (process.stdout.columns >= 60) {
      console.log(TextStyles.tinaOrange(`${ascii.errorArt}`));
    }

    console.error('Error running create-tina-app:', error);
    console.error(
      `\n💬 Need more help? Reach out to the TinaCMS community at ${TextStyles.link(
        DISCORD_SUPPORT_URL
      )}`
    );

    // Generate identifiers for error tracking if not already available
    const sessionId = generateSessionId();
    const userId = await getAnonymousUserId();

    postHogCaptureError(posthogClient, userId, sessionId, error, {
      errorCode: ERROR_CODES.ERR_UNCAUGHT,
      errorCategory: 'uncategorized',
      step: 'unknown',
      fatal: true,
      additionalProperties: {},
    });

    if (posthogClient) {
      await posthogClient.shutdown();
    }

    process.exit(1);
  })
  .then(async () => {
    if (posthogClient) {
      await posthogClient.shutdown();
    }
  });
