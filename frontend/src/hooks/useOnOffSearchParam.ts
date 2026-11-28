import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';

const OFF_VALUE = 'off';

// ?<nome>=on / ?<nome>=off (Ctrl+K palette) turns a mode on or off and leaves
// the URL, so as not to fight with the button afterwards. `apply` must be
// stable.
export function useOnOffSearchParam(name: string, apply: (isOn: boolean) => void) {
  const [searchParams, setSearchParams] = useSearchParams();
  const value = searchParams.get(name);

  useEffect(() => {
    if (value === null) return;
    apply(value !== OFF_VALUE);
    setSearchParams(
      (params) => {
        params.delete(name);
        return params;
      },
      { replace: true },
    );
  }, [value, name, apply, setSearchParams]);
}
