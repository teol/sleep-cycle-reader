<script lang="ts">
  import { LoaderCircle } from 'lucide-svelte';
  import { onMount, tick } from 'svelte';
  import * as api from '#lib/api';
  import { autoLockChoices, autoLockMinutes, setAutoLockMinutes } from '#lib/auto-lock';
  import { MIN_PASSWORD_LENGTH, passwordLength, type ProtectionState } from '#lib/contracts';

  let { onlock }: { onlock: () => Promise<void> } = $props();

  type Task = 'enable' | 'change' | 'disable';
  const submitLabels = {
    enable: ['Encrypt my data', 'Encrypting…'],
    change: ['Change password', 'Changing…'],
    disable: ['Remove password', 'Removing…'],
  } as const;

  let protection = $state<ProtectionState | null>(null);
  let task = $state<Task | null>(null);
  let current = $state('');
  let next = $state('');
  let confirmation = $state('');
  let visible = $state(false);
  let working = $state(false);
  let error = $state('');
  let notice = $state('');
  let autoLock = $state(autoLockMinutes());
  let autoLockKept = $state<ReturnType<typeof setAutoLockMinutes>>('saved');
  let form = $state<HTMLFormElement>();

  const message = (cause: unknown) =>
    cause instanceof Error ? cause.message : 'This did not work. Please try again.';

  onMount(() => {
    api.protection().then(
      (state) => (protection = state),
      (cause) => (error = message(cause)),
    );
  });

  async function open(chosen: Task | null) {
    task = chosen;
    current = next = confirmation = error = notice = '';
    visible = false;
    await tick();
    form?.querySelector('input')?.focus();
  }

  async function submit(chosen: Task) {
    if (working) return;
    error = '';
    if (chosen !== 'disable') {
      if (passwordLength(next) < MIN_PASSWORD_LENGTH)
        return void (error = `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      if (next !== confirmation) return void (error = 'The two new passwords are different.');
    }
    working = true;
    try {
      protection = await (chosen === 'enable'
        ? api.protect('enable', { password: next })
        : chosen === 'change'
          ? api.protect('change', { password: current, newPassword: next })
          : api.protect('disable', { password: current }));
      // Done, but the database could not be opened again: nothing loaded may stay on the page.
      if (protection.supported && protection.locked) return location.reload();
      if (chosen === 'disable') {
        autoLock = 0;
        setAutoLockMinutes(0);
      }
      await open(null);
      notice = {
        enable: 'Your sleep data is now encrypted.',
        change: 'Your password has changed.',
        disable: 'Your sleep data is no longer encrypted.',
      }[chosen];
    } catch (cause) {
      error = message(cause);
    } finally {
      working = false;
    }
  }
</script>

<section aria-labelledby="protection-title">
  <h3 id="protection-title">Password</h3>
  {#if protection?.supported === false}
    <p>This copy does not encrypt its data.</p>
    <p class="hint">Only the desktop application can protect your sleep data with a password.</p>
  {:else if protection?.locked}
    <p>Your sleep data is encrypted and locked.</p>
    <p class="hint">Unlock it to change or remove the password.</p>
  {:else if protection && task}
    {@const chosen = task}
    <form
      bind:this={form}
      onsubmit={(event) => {
        event.preventDefault();
        void submit(chosen);
      }}
    >
      {#if chosen === 'enable'}
        <p class="warning">
          <strong>Nobody can recover a forgotten password.</strong> Without it, you would have to import
          your Sleep Cycle export again.
        </p>
      {:else if chosen === 'disable'}
        <p>Your sleep data will be readable by anyone who can open the files of this computer.</p>
      {/if}
      {#if chosen !== 'enable'}
        <label>
          Current password
          <input
            class="control"
            type={visible ? 'text' : 'password'}
            bind:value={current}
            autocomplete="current-password"
            maxlength="1024"
            required
          />
        </label>
      {/if}
      {#if chosen !== 'disable'}
        <label>
          New password
          <input
            class="control"
            type={visible ? 'text' : 'password'}
            bind:value={next}
            autocomplete="new-password"
            aria-describedby="password-advice"
            maxlength="1024"
            required
          />
        </label>
        <p id="password-advice" class="hint">
          At least {MIN_PASSWORD_LENGTH} characters. Several unrelated words are strong and easy to remember.
        </p>
        <label>
          Repeat the new password
          <input
            class="control"
            type={visible ? 'text' : 'password'}
            bind:value={confirmation}
            autocomplete="new-password"
            maxlength="1024"
            required
          />
        </label>
      {/if}
      <label class="show"><input type="checkbox" bind:checked={visible} />Show what I type</label>
      {#if chosen === 'enable'}
        <p class="hint">
          Your CSV exports and any copies of the database made before today stay readable: delete
          them, or keep them somewhere safe.
        </p>
      {/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="button" class="btn-plain" disabled={working} onclick={() => open(null)}>
          Cancel
        </button>
        <button class="btn-fill" disabled={working}>
          {#if working}<LoaderCircle size={15} class="spin" />{/if}
          {submitLabels[chosen][working ? 1 : 0]}
        </button>
      </div>
    </form>
  {:else if protection}
    {#if notice}<p role="status">{notice}</p>{/if}
    {#if protection.encrypted}
      {#if !notice}<p>Your sleep data is encrypted.</p>{/if}
      <div class="actions">
        <button
          class="btn-fill"
          onclick={() => onlock().catch((cause) => (error = message(cause)))}
        >
          Lock now
        </button>
        <button class="btn-plain" onclick={() => open('change')}>Change password…</button>
        <button class="btn-plain" onclick={() => open('disable')}>Remove password…</button>
      </div>
      <label class="auto">
        Lock when the application is not used
        <select
          class="control"
          bind:value={autoLock}
          onchange={() => {
            autoLockKept = setAutoLockMinutes(autoLock);
            if (autoLockKept === 'refused') autoLock = autoLockMinutes();
          }}
        >
          {#each autoLockChoices as minutes (minutes)}
            <option value={minutes}>{minutes ? `After ${minutes} minutes` : 'Never'}</option>
          {/each}
        </select>
      </label>
      {#if autoLockKept === 'window'}
        <p class="hint" role="status">
          This choice applies until this window closes: it could not be saved.
        </p>
      {:else if autoLockKept === 'refused'}
        <p class="error" role="alert">This choice could not be saved. Nothing was changed.</p>
      {/if}
    {:else}
      <div class="row">
        <p class="hint">
          Encrypts your sleep data on this computer. The application then asks for the password each
          time it opens.
        </p>
        <button class="btn-plain" onclick={() => open('enable')}>Set a password…</button>
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
  {:else if error}
    <p class="error" role="alert">{error}</p>
  {/if}
</section>

<style>
  form {
    display: grid;
    gap: 12px;
  }
  label {
    display: grid;
    gap: 5px;
    font-weight: 550;
  }
  .hint#password-advice {
    margin-top: -6px;
  }
  .warning {
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--lamp-soft);
  }
  .show {
    display: flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    font-weight: 400;
    cursor: pointer;
  }
  .show input {
    width: 16px;
    height: 16px;
    accent-color: var(--fill);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .row button {
    flex: none;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  form .actions {
    justify-content: flex-end;
  }
  .auto {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    font-weight: 400;
  }
</style>
