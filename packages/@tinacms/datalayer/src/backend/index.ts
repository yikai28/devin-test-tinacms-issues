import type { IncomingMessage, ServerResponse } from 'http';

type DatabaseClient = any;

export interface BackendAuthProvider {
  initialize?: () => Promise<void>;
  isAuthorized: (
    req: IncomingMessage,
    res: ServerResponse
  ) => Promise<
    | {
        isAuthorized: true;
      }
    | {
        isAuthorized: false;
        errorMessage: string;
        errorCode: number;
      }
  >;
  extraRoutes?: {
    [key: string]: {
      secure?: boolean;
      handler: NodeRouteHandler;
    };
  };
}
export const LocalBackendAuthProvider = () =>
  ({
    isAuthorized: async () => ({ isAuthorized: true }),
  }) as BackendAuthProvider;

export interface TinaBackendOptions {
  /**
   * The database client to use. Imported from tina/__generated__/databaseClient
   */
  databaseClient: DatabaseClient;
  /**
   * The auth provider to use
   */
  authProvider: BackendAuthProvider;
  /**
   * Options to configure the backend
   */
  options?: {
    /**
     *  The base path for the api routes (defaults to /api/tina)
     *
     * @default /api/tina
     */
    basePath?: string;
  };
}
export type NodeApiHandler = (
  req: IncomingMessage,
  res: ServerResponse
) => Promise<void>;

type NodeRouteHandlerOptions = Required<TinaBackendOptions['options']>;

type NodeRouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  opts: NodeRouteHandlerOptions
) => Promise<void>;

export function TinaNodeBackend({
  authProvider,
  databaseClient,
  options,
}: TinaBackendOptions) {
  const { initialize, isAuthorized, extraRoutes } = authProvider;
  initialize?.().catch((e) => {
    console.error(e);
  });
  const basePath = options?.basePath
    ? `/${options.basePath.replace(/^\/?/, '').replace(/\/?$/, '')}/`
    : '/api/tina/';

  const opts: NodeRouteHandlerOptions = {
    basePath,
  };
  const handler = MakeNodeApiHandler({
    isAuthorized,
    extraRoutes,
    databaseClient,
    opts,
  });
  return handler;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.write(JSON.stringify(body));
  res.end();
}

function MakeNodeApiHandler({
  isAuthorized,
  extraRoutes,
  databaseClient,
  opts,
}: BackendAuthProvider & {
  databaseClient: DatabaseClient;
  opts: NodeRouteHandlerOptions;
}) {
  const tinaBackendHandler: NodeApiHandler = async (req, res) => {
    // remove leading slash
    const rawUrl = req.url ?? '/';
    const path = rawUrl.startsWith('/') ? rawUrl.slice(1) : rawUrl;

    // The domain is not important here, we just need to parse the pathname.
    let url: URL;
    try {
      url = new URL(path, 'http://localhost');
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL' });
      return;
    }

    // Remove the basePath from the url
    const routes = url.pathname?.replace(opts.basePath, '')?.split('/');

    if (typeof routes === 'string') {
      throw new Error(
        'Please name your next api route [...routes] not [route]'
      );
    }
    if (!routes?.length) {
      console.error(
        `A request was made to ${opts.basePath} but no route was found`
      );
      sendJson(res, 404, { error: 'not found' });
      return;
    }

    const allRoutes: BackendAuthProvider['extraRoutes'] = {
      gql: {
        handler: async (req, res, _opts) => {
          if (req.method !== 'POST') {
            sendJson(res, 405, {
              error:
                'Method not allowed. Only POST requests are supported by /gql',
            });
            return;
          }

          // @ts-ignore
          const body = req.body;
          if (!body || typeof body !== 'object') {
            console.error(
              'Please make sure that you have a body parser set up for your server and req.body is defined'
            );
            sendJson(res, 400, { error: 'no body' });
            return;
          }
          if (typeof body.query !== 'string' || !body.query.trim()) {
            sendJson(res, 400, { error: 'no query' });
            return;
          }
          const { query, variables } = body;

          try {
            const result = await databaseClient.request({
              query,
              variables: variables ?? {},
              // @ts-ignore
              user: req?.session?.user,
            });
            sendJson(res, 200, result);
          } catch (error) {
            console.error('Error handling GraphQL request:', error);
            sendJson(res, 500, {
              errors: [{ message: 'Internal server error' }],
            });
          }
        },
        secure: true,
      },
      ...(extraRoutes || {}),
    };

    const [action] = routes;

    if (!action || !Object.prototype.hasOwnProperty.call(allRoutes, action)) {
      console.error(`Error: ${action} not found in routes`);
      sendJson(res, 404, { error: 'Route not found' });
      return;
    }
    const currentRoute = allRoutes[action];
    const { handler, secure } = currentRoute;
    if (secure) {
      let isAuth: Awaited<ReturnType<BackendAuthProvider['isAuthorized']>>;
      try {
        isAuth = await isAuthorized(req, res);
      } catch (error) {
        console.error('Error authorizing request:', error);
        sendJson(res, 500, { error: 'Internal server error' });
        return;
      }
      if (isAuth.isAuthorized === false) {
        sendJson(res, isAuth.errorCode, {
          error: isAuth.errorMessage || 'not found',
        });
        return;
      }
    }
    return handler(req, res, opts);
  };

  return tinaBackendHandler;
}
