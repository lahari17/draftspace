import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ME_QUERY_KEY } from '../auth/useAuth';
import { isApiError } from './client';

/** Creates the app's QueryClient. Any 401 from the API marks the user as signed out. */
export function createQueryClient() {
  const handleError = (err: unknown) => {
    if (isApiError(err, 401)) queryClient.setQueryData(ME_QUERY_KEY, null);
  };

  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
    defaultOptions: {
      queries: {
        // Retry only transient failures (network/5xx), never client errors.
        retry: (count, err) => count < 2 && (!isApiError(err) || err.status === 0 || err.status >= 500),
        refetchOnWindowFocus: false,
      },
    },
  });
  return queryClient;
}
