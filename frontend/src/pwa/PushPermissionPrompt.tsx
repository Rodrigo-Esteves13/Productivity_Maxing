import { Suspense, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { lazyWithPreload } from '../lib/lazyWithPreload';
import type { User } from '../types/models';
import { wasPushPromptAnswered } from './pushPromptStorage';

const PushPromptDialog = lazyWithPreload(() => import('./PushPromptDialog'));

// Mounted once (AppRouter). Asks for notifications right on entry, instead
// of leaving them hidden in the Profile, but only when it makes sense: signed
// in, browser with push, server configured, notifications still
// off on this device and the question still unanswered.
export default function PushPermissionPrompt() {
  const { isAuthenticated, user, updateUser } = useAuth();
  if (!isAuthenticated || !user) return null;
  // key: switching account in the same browser reads that account's answer again.
  return <PushPromptGate key={user.id} user={user} onUserUpdate={updateUser} />;
}

interface GateProps {
  user: User;
  onUserUpdate: (user: User) => void;
}

function PushPromptGate({ user, onUserUpdate }: GateProps) {
  const [isAnswered, setIsAnswered] = useState(() => wasPushPromptAnswered(user.id));
  if (isAnswered) return null;
  // Only mounts the dialog (and the GET /push/public-key) while there is no answer.
  return (
    <Suspense fallback={null}>
      <PushPromptDialog user={user} onUserUpdate={onUserUpdate} onDone={() => setIsAnswered(true)} />
    </Suspense>
  );
}
