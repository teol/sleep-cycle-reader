<script lang="ts">
  import { LoaderCircle, X } from 'lucide-svelte';
  import ProtectionSettings from './ProtectionSettings.svelte';
  import {
    checksAtStartup,
    runUpdate,
    setChecksAtStartup,
    updateFailure,
    updateState,
  } from '#lib/updates';

  let { open = $bindable(), onlock }: { open: boolean; onlock: () => Promise<void> } = $props();

  let dialog: HTMLDialogElement;
  let atStartup = $state(false);

  $effect(() => {
    if (open && !dialog.open) {
      atStartup = checksAtStartup();
      dialog.showModal();
    } else if (!open && dialog.open) dialog.close();
  });

  let update = $derived($updateState?.supported ? $updateState : null);
  let error = $derived($updateFailure || update?.error);
  let message = $derived.by(() => {
    if (!update) return '';
    switch (update.phase) {
      case 'idle':
        return 'Updates have not been checked yet.';
      case 'checking':
        return 'Checking for updates…';
      case 'current':
        return 'You have the latest version.';
      case 'available':
        return `Version ${update.latestVersion} is available.`;
      case 'downloading':
        return `Downloading version ${update.latestVersion}: ${update.progress}%`;
      case 'ready':
        return `Version ${update.latestVersion} is ready to install.`;
      case 'installing':
        return `Installing version ${update.latestVersion}…`;
    }
  });
</script>

<!-- A click on the dialog element itself, not on its content, is a click on the backdrop. -->
<dialog
  bind:this={dialog}
  aria-labelledby="settings-title"
  onclose={() => (open = false)}
  onclick={(event) => {
    if (event.target === dialog) dialog.close();
  }}
>
  <div class="content">
    <header>
      <h2 id="settings-title">Settings</h2>
      <button
        class="icon-button"
        aria-label="Close settings"
        title="Close (Esc)"
        onclick={() => dialog.close()}
      >
        <X size={17} />
      </button>
    </header>

    <section aria-labelledby="updates-title">
      <h3 id="updates-title">Updates</h3>
      {#if update}
        <div class="row">
          <div>
            <p role="status">{message}</p>
            <p class="hint">Installed: version {update.currentVersion}</p>
          </div>
          {#if update.phase === 'available'}
            <button class="btn-fill" onclick={() => runUpdate('download')}>
              {update.method === 'browser' ? 'Open download page' : 'Download'}
            </button>
          {:else if update.phase === 'ready'}
            <button class="btn-fill" onclick={() => runUpdate('install')}>
              Restart and install
            </button>
          {:else if update.phase === 'idle' || update.phase === 'current'}
            <button class="btn-plain" onclick={() => runUpdate('check')}>Check for updates</button>
          {:else}
            <LoaderCircle size={18} class="spin" aria-hidden="true" />
          {/if}
        </div>
        {#if update.phase === 'downloading'}
          <progress max="100" value={update.progress} aria-label="Download progress"></progress>
        {/if}
        {#if update.phase === 'available' && update.method === 'browser'}
          <p class="hint">
            Download the disk image, quit the application, then replace it in your Applications
            folder. Your sleep data is kept.
          </p>
        {/if}
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <label class="choice">
          <input
            type="checkbox"
            bind:checked={atStartup}
            onchange={() => setChecksAtStartup(atStartup)}
          />
          <span>
            Check when the application opens
            <span class="hint">This contacts GitHub. Your sleep data is never sent.</span>
          </span>
        </label>
      {:else if $updateState}
        <p>This copy does not update itself.</p>
        <p class="hint">
          Only the installed desktop application does. Update a copy run from source with Git.
        </p>
      {:else if error}
        <p class="error" role="alert">{error}</p>
      {/if}
    </section>

    <!-- Unmounted with the dialog, so that no typed password outlives it. -->
    {#if open}<ProtectionSettings {onlock} />{/if}
  </div>
</dialog>

<style>
  dialog {
    width: min(480px, calc(100vw - 32px));
    max-height: calc(100dvh - 32px);
    margin: auto;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--surface);
    box-shadow: var(--shadow);
    color: var(--ink);
  }
  dialog::backdrop {
    background: rgb(10 13 36 / 0.45);
  }
  .content {
    padding: 12px 20px 22px;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-right: -8px;
  }
  h2 {
    font-size: 15px;
    font-weight: 650;
  }
  .content :global(section) {
    display: grid;
    gap: 12px;
    padding-top: 12px;
  }
  .content :global(section + section) {
    margin-top: 14px;
  }
  .content :global(h3) {
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
    font-weight: 650;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    min-height: 40px;
  }
  .content :global(.hint) {
    color: var(--ink-3);
    font-size: 12px;
    font-weight: 400;
  }
  .content :global(.error) {
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--danger-soft);
  }
  progress {
    appearance: none;
    width: 100%;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: var(--sunken);
  }
  progress::-webkit-progress-bar {
    background: var(--sunken);
  }
  progress::-webkit-progress-value {
    background: var(--fill);
  }
  progress::-moz-progress-bar {
    background: var(--fill);
  }
  .choice {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    cursor: pointer;
  }
  .choice input {
    width: 16px;
    height: 16px;
    margin-top: 1px;
    accent-color: var(--fill);
  }
  .choice .hint {
    display: block;
  }
</style>
