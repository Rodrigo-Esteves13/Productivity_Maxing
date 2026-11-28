import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { readDailyDigestEnabled } from '../../hooks/useDailyDigestPref';
import { consumeSlot, isSlotUsed } from '../../lib/dailyDigest';
import { todayKey } from '../../lib/dateKey';
import DailyDigestCard from './DailyDigestCard';

const DASHBOARD_PATH = '/dashboard';

// The preference is read on every render (changes in Profile without remounting this).
// Mounted once in AppRouter (needs the Router). Only exists on the Dashboard,
// with a signed-in session, the preference on and today's slot unused. On
// leaving the Dashboard after being shown, it stays closed until tomorrow.
export default function DailyDigestHost() {
  const { isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const [now] = useState(() => new Date());
  const [shown, setShown] = useState(false);
  const [closed, setClosed] = useState(false);

  const onDashboard = pathname === DASHBOARD_PATH;
  const day = todayKey(now);

  useEffect(() => {
    if (shown && !onDashboard) setClosed(true);
  }, [shown, onDashboard]);

  const handleShown = useCallback(() => {
    consumeSlot(day);
    setShown(true);
  }, [day]);
  const handleDismiss = useCallback(() => setClosed(true), []);

  if (!isAuthenticated || !readDailyDigestEnabled() || !onDashboard || closed) return null;
  if (!shown && isSlotUsed(day)) return null;
  return <DailyDigestCard now={now} onShown={handleShown} onDismiss={handleDismiss} />;
}
