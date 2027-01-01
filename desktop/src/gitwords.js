// Git's and GitHub's errors as plain sentences that say what to do next.
const SAYS = [
  [/^STOPPED$/, 'Stopped.'],
  [/^SIGN_IN_AGAIN$/, 'Your GitHub sign-in has run out. Sign in again.'],
  [/^SIGN_IN$|could not read (Username|Password)|terminal prompts disabled/i, 'GitHub needs you to sign in first.'],
  [/^NO_REMOTE$/, 'This project isn’t on GitHub yet. Choose File > Put on GitHub.'],
  [/exceeds GitHub.?s file size limit|GH001/i, m => `${m.match(/File (.+?) is [\d.]+/)?.[1] || 'A file'} is too big for GitHub, which stops at 100 MB. It is in one of your commits, so ask your teacher or a teammate for help taking it out.`],
  [/GH013|push protection|cannot contain secrets/i, 'GitHub found a password or key in your commits and refused them. Treat that key as leaked: make a new one, then ask for help taking the old one out of the history.'],
  [/without .?workflows?.? (scope|permission)/i, 'Your token may not change GitHub’s automatic checks (.github/workflows). Make a new token with "workflow" ticked too.'],
  [/GH006|protected branch|pre-receive hook declined|push declined/i, 'This branch is protected on GitHub, so nobody can push to it directly. Make a new branch, then push that.'],
  [/fetch first|non-fast-forward|\[rejected\]|cannot lock ref .* is at/i, 'Your teammate pushed first. Pull, then push again.'],
  [/Authentication failed|Invalid username or (password|token)|HTTP 401|Password authentication is not supported/i, 'GitHub didn’t accept your sign-in. Sign in again.'],
  [/Write access to repository not granted|Permission to .+ denied|error: 403/i, 'Your account may look at this project but not change it. Ask the owner to invite you.'],
  [/Repository not found|repository '.*' not found|does not appear to be a git repository/i, 'That project couldn’t be found, or your account can’t see it. Check the link, or ask for an invitation.'],
  [/Permission denied \(publickey|Host key verification failed/i, 'This project uses an SSH key, and it wasn’t accepted. Type "git pull" in the terminal to see what it asks.'],
  [/Could not resolve host|Failed to connect|Connection (timed out|refused|reset)|Couldn't connect|Operation too slow|timed out|unable to access .*(network|connect)|early EOF|RPC failed|unexpected disconnect|Could not read from remote/i, 'Couldn’t reach GitHub. Check your internet connection, then try again.'],
  [/SSL|certificate/i, 'This network got in the way of a safe connection to GitHub. Try another network.'],
  [/index\.lock|Another git process/i, 'Another Git command is still running. Wait a moment, then try again.'],
  [/unrelated histories/i, 'This folder and the project on GitHub started separately, so Git can’t join them. Copy the project from GitHub, then move your files into that copy.'],
  [/untracked working tree files would be overwritten/i, 'That would replace files Git doesn’t know about yet. Commit or move them first.'],
  [/local changes .*would be overwritten|Please commit your changes|contains modified or untracked/i, 'You have changes that aren’t committed. Commit them first, then try again.'],
  [/not uptodate|could not reset index|Could not write new index/i, 'A file has changed since the pull, so it can’t be cancelled cleanly. Undo that change, or finish the pull instead.'],
  [/unmerged files|not concluded your merge|MERGE_HEAD exists|need to resolve your current index|needs merge/i, 'Finish or cancel the pull that is under way first.'],
  [/src refspec .* does not match/i, 'Commit something first, then push.'],
  [/nothing to commit|nothing added to commit/i, 'There is nothing to commit.'],
  [/a branch named .* already exists/i, 'There is already a branch with that name.'],
  [/is not a valid branch name|invalid reference/i, 'That name can’t be used for a branch. Leave out spaces and symbols.'],
  [/dubious ownership/i, 'This folder belongs to another user of this Mac, so Git won’t open it.'],
  [/No space left/i, 'Your disk is full. Make some room, then try again.'],
];
export function gitSays(m) { const f = SAYS.find(([re]) => re.test(m)); return f ? typeof f[1] === 'function' ? f[1](m) : f[1] : ''; }
// For our own dialogs: a plain sentence whatever happens.
export const inWords = m => gitSays(m) || (m.split('\n').find(l => /error|fatal/i.test(l)) || m.split('\n')[0]).replace(/^(fatal|error): /, '');
const steps = [[60, 'minute'], [24, 'hour'], [7, 'day'], [4.35, 'week'], [12, 'month'], [1e9, 'year']], rel = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' });
export function ago(at) { let n = (Date.now() - Date.parse(at)) / 60000; if (!(n >= 1)) return 'just now'; for (const [by, unit] of steps) { if (n < by) return rel.format(-Math.floor(n), unit); n /= by; } }
