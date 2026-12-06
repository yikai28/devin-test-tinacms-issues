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
    const path = req.url?.startsWith('/') ? req.url.slice(1) : req.url;

    // The domain is not important here, we just need to parse the pathName
    const url = new URL(path, `http://${req.headers?.host || 'localhost'}`);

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
      res.statusCode = 404;
      res.write(JSON.stringify({ error: 'not found' }));
      res.end();
      return;
    }

    const allRoutes: BackendAuthProvider['extraRoutes'] = {
      gql: {
        handler: async (req, res, _opts) => {
          const sendJson = (statusCode: number, body: unknown) => {
            res.statusCode = statusCode;
            res.setHeader('Content-Type', 'application/json');
            res.write(JSON.stringify(body));
            res.end();
          };

          if (req.method !== 'POST') {
            sendJson(405, {
              error:
                'Method not allowed. Only POST requests are supported by /gql',
            });
            return;
          }

          // @ts-ignore
          const body = req.body;
          if (!body) {
            console.error(
              'Please make sure that you have a body parser set up for your server and req.body is defined'
            );
            sendJson(400, { error: 'no body' });
            return;
          }
          if (!body.query) {
            sendJson(400, { error: 'no query' });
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
            sendJson(200, result);
          } catch (error) {
            console.error('Error handling GraphQL request:', error);
            let message = 'Internal server error';
            if (error instanceof Error && error.message) {
              message = error.message;
            }
            sendJson(500, { errors: [{ message }] });
          }
        },
        secure: true,
      },
      ...(extraRoutes || {}),
    };

    const [action] = routes;

    const currentRoute = allRoutes[action];

    if (!currentRoute) {
      res.statusCode = 404;
      const errorMessage = `Error: ${action} not found in routes`;
      console.error(errorMessage);
      res.write(JSON.stringify({ error: errorMessage }));
      res.end();
      return;
    }
    const { handler, secure } = currentRoute;
    if (secure) {
      const isAuth = await isAuthorized(req, res);
      if (isAuth.isAuthorized === false) {
        res.statusCode = isAuth.errorCode;
        res.write(
          JSON.stringify({ error: isAuth.errorMessage || 'not found' })
        );
        res.end();
        return;
      }
    }
    return handler(req, res, opts);
  };

  return tinaBackendHandler;
}
