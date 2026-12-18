<script lang="ts">
  import { LoaderCircle, LockKeyhole } from 'lucide-svelte';
  import { onMount } from 'svelte';
  import * as api from '#lib/api';
  import { setAutoLockMinutes } from '#lib/auto-lock';

  let { onopen }: { onopen: () => void } = $props();

  let password = $state('');
  let error = $state('');
  let working = $state<'unlock' | 'start-over' | null>(null);
  let input: HTMLInputElement;

  onMount(() => {
    // A dialog that is open keeps the focus.
    if (!document.querySelector('dialog[open]')) input.focus();
  });

  async function run(action: 'unlock' | 'start-over') {
    if (working) return;
    working = action;
    error = '';
    try {
      await (action === 'unlock' ? api.protect('unlock', { password }) : api.protect('start-over'));
      // The next database has no password to ask for.
      if (action === 'start-over') setAutoLockMinutes(0);
      password = '';
      onopen();
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Could not open your sleep data.';
      working = null;
      input.select();
    }
  }
</script>

<main class="locked">
  <form
    onsubmit={(event) => {
      event.preventDefault();
      void run('unlock');
    }}
  >
    <h1 class="display">Your nights are locked.</h1>
    <label for="unlock-password">Password</label>
    <div class="entry">
      <input
        bind:this={input}
        bind:value={password}
        id="unlock-password"
        class="control"
        type="password"
        autocomplete="current-password"
        maxlength="1024"
        required
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? 'unlock-error' : undefined}
      />
      <button class="btn-fill" disabled={working !== null}>
        {#if working === 'unlock'}<LoaderCircle
            size={16}
            class="spin"
          />Unlocking…{:else}<LockKeyhole size={16} />Unlock{/if}
      </button>
    </div>
    {#if error}<p id="unlock-error" class="error" role="alert">{error}</p>{/if}
  </form>
  <details>
    <summary>Forgot your password?</summary>
    <p>
      Nobody can recover it, and your nights cannot be read without it. You can start again with an
      empty application, then import your Sleep Cycle export.
    </p>
    <p>The encrypted nights are kept in a separate file, in case you remember the password.</p>
    <button class="btn-plain" disabled={working !== null} onclick={() => run('start-over')}>
      Start again without these nights
    </button>
  </details>
</main>

<style>
  .locked {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 40px;
    padding: 9vh max(var(--gutter), 7vw) 36px;
    background: linear-gradient(var(--sky-dusk), var(--sky-evening) 45%, var(--sky-midnight));
  }
  h1 {
    max-width: 12em;
    margin-bottom: 32px;
    font-size: clamp(32px, 5.4vw, 68px);
  }
  label {
    display: block;
    margin-bottom: 6px;
    font-weight: 550;
  }
  .entry {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .entry input {
    flex: 0 1 340px;
    min-height: 42px;
    font-size: 15px;
  }
  .entry button {
    min-height: 42px;
    padding: 0 20px;
    border-radius: 9px;
    font-size: 15px;
  }
  .error {
    width: fit-content;
    margin-top: 12px;
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--danger-soft);
  }
  details {
    max-width: 36em;
    color: var(--ink-2);
  }
  summary {
    width: fit-content;
    color: var(--ink);
    font-weight: 550;
    cursor: pointer;
  }
  details p {
    margin: 10px 0;
  }
</style>
