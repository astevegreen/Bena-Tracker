// How to let someone sign in, with the two IDs that it takes. The allowlist can only be written in Firebase's console,
// so the app can show the way but never do it.
import { useMembers, useRepository } from '../../../data/hooks.ts';
import { useSessionValue } from '../../../data/session-context.tsx';
import { CopyField } from '../../copy-field.tsx';
import { inOrder } from './order.ts';

export function MembersHelp() {
  const { householdId, memberId } = useRepository();
  const demo = useSessionValue().session.kind === 'demo';
  const members = useMembers();
  const everyone = members.status === 'ready' ? inOrder(members.value) : [];
  const others = everyone
    .map(({ id, name }, index) => ({
      id,
      // Two people can share a name: then the number that the page gives them tells them apart.
      who:
        everyone.filter((other) => other.name === name).length > 1
          ? `${name} (person ${index + 1})`
          : name,
    }))
    .filter(({ id }) => id !== memberId);
  return (
    <div className="grid gap-4">
      <p>
        Everyone who signs in to this household sees the same cards and credits, and a change on one
        phone shows on the others. Whoever runs this app lets each person in once, in Firebase.
      </p>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>On this page, add the person if they aren’t on the list yet.</li>
        <li>
          On a computer, open{' '}
          <a
            href="https://console.firebase.google.com/"
            target="_blank"
            rel="noreferrer"
            className="text-accent-text underline"
          >
            the Firebase console
          </a>
          , your project, <b>Firestore</b>, then <b>Data</b>, and the collection{' '}
          <code>allowlist</code>.
        </li>
        <li>
          Add a document. Its <b>Document ID</b> is their Google address, all in lower case.
        </li>
        <li>
          Give it two fields of type string: <code>householdId</code> and <code>memberId</code>,
          with the IDs below.
        </li>
        <li>They open this app on their own phone and sign in with that Google account.</li>
      </ol>
      {demo ? (
        <p className="rounded-xl bg-notice-soft p-3 text-sm text-notice">
          This is the demo: nobody can be let in here, and its IDs are made up.
        </p>
      ) : null}
      <CopyField label="householdId" what="household ID" value={householdId} />
      {others.map(({ id, who }) => (
        <CopyField key={id} label={`memberId for ${who}`} what={`ID for ${who}`} value={id} />
      ))}
      {members.status === 'ready' && others.length === 0 ? (
        <p>Nobody else is on the list yet. Once you add someone, their ID shows here.</p>
      ) : null}
      <p className="text-sm text-ink-muted">
        Copy the ID exactly before they first sign in: with another one, they are added a second
        time. Never give one person’s ID to another, who would get their records. To end someone’s
        access, delete their document in <code>allowlist</code>. Removing them from this page
        doesn’t do that.
      </p>
    </div>
  );
}
