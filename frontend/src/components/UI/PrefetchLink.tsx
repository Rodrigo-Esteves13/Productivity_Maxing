import { Link, type LinkProps } from 'react-router-dom';
import { preloadRoute } from '../../routes/pages';

// <Link> that starts downloading the target page on mouse hover, keyboard
// focus or touch: when the click arrives, the JS is already there.
export default function PrefetchLink({ to, onPointerEnter, onFocus, onTouchStart, ...rest }: LinkProps) {
  const path = typeof to === 'string' ? to : (to.pathname ?? '');
  return (
    <Link
      to={to}
      onPointerEnter={(e) => {
        preloadRoute(path);
        onPointerEnter?.(e);
      }}
      onFocus={(e) => {
        preloadRoute(path);
        onFocus?.(e);
      }}
      onTouchStart={(e) => {
        preloadRoute(path);
        onTouchStart?.(e);
      }}
      {...rest}
    />
  );
}
