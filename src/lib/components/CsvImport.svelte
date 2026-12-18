<script lang="ts">
  import { FileUp, X } from 'lucide-svelte';
  import { onDestroy } from 'svelte';
  import * as api from '#lib/api';
  import AppMessage from './AppMessage.svelte';

  let {
    allowed,
    importing = $bindable(false),
    onimported,
  }: {
    allowed: boolean;
    importing: boolean;
    onimported: () => void;
  } = $props();

  const canImport = $derived(allowed && !importing);
  let dragging = $state(false);
  let importError = $state('');
  let notice = $state('');
  let noticeHeld = $state(false);
  let fileInput = $state<HTMLInputElement>();
  let importController: AbortController | undefined;

  onDestroy(() => importController?.abort());

  // A confirmation needs no answer: it leaves on its own unless someone is reading it.
  $effect(() => {
    if (!notice || noticeHeld) return;
    const timer = setTimeout(() => (notice = ''), 5000);
    return () => clearTimeout(timer);
  });

  export function chooseFile() {
    if (canImport) fileInput?.click();
  }
  function fileChosen(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void importFile(file);
  }
  async function importFile(file: File) {
    if (!canImport) return;
    importing = true;
    importError = '';
    notice = '';
    noticeHeld = false;
    const controller = new AbortController();
    importController = controller;
    try {
      const result = await api.import(file, controller.signal);
      if (controller.signal.aborted) return;
      const unfinished = result.unfinished
        ? ` ${result.unfinished.toLocaleString('en-US')} unfinished ${result.unfinished === 1 ? 'session' : 'sessions'} ignored.`
        : '';
      notice = `${result.inserted.toLocaleString('en-US')} ${result.inserted === 1 ? 'night' : 'nights'} imported. ${result.skipped.toLocaleString('en-US')} already present and skipped.${unfinished}`;
      onimported();
    } catch (cause) {
      if (!controller.signal.aborted)
        importError =
          cause instanceof Error ? cause.message : 'Import failed. Please try your CSV again.';
    } finally {
      importController = undefined;
      if (!controller.signal.aborted) importing = false;
    }
  }

  const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  function dragover(event: DragEvent) {
    if (!hasFile(event)) return;
    event.preventDefault();
    dragging = canImport;
  }
  function drop(event: DragEvent) {
    if (!hasFile(event)) return;
    event.preventDefault();
    dragging = false;
    const file = event.dataTransfer?.files[0];
    if (file) void importFile(file);
  }
</script>

<svelte:window
  ondragover={dragover}
  ondragleave={(event) => {
    if (!event.relatedTarget) dragging = false;
  }}
  ondrop={drop}
/>

{#if allowed}
  <input
    bind:this={fileInput}
    hidden
    type="file"
    accept=".csv,text/csv"
    aria-label="Choose a Sleep Cycle CSV export"
    onchange={fileChosen}
    disabled={importing}
  />
{/if}

{#if allowed && importError}
  <AppMessage role="alert">
    <p>{importError}</p>
    <button class="text-button" onclick={chooseFile} disabled={importing}>
      Choose another file
    </button>
    <button
      class="icon-button"
      aria-label="Dismiss import error"
      onclick={() => (importError = '')}
    >
      <X size={15} />
    </button>
  </AppMessage>
{/if}
{#if allowed && notice}
  <AppMessage role="status" onhold={(value) => (noticeHeld = value)}>
    <p>{notice}</p>
    <button
      class="icon-button"
      aria-label="Dismiss import confirmation"
      onclick={() => (notice = '')}
    >
      <X size={15} />
    </button>
  </AppMessage>
{/if}
{#if canImport && dragging}
  <div class="drop" aria-hidden="true">
    <p class="display"><FileUp size={30} strokeWidth={1.5} />Drop to import your nights</p>
  </div>
{/if}

<style>
  .drop {
    position: fixed;
    z-index: 30;
    inset: 0;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--paper) 88%, transparent);
    pointer-events: none;
  }
  .drop::before {
    content: '';
    position: absolute;
    inset: 16px;
    border: 2px dashed var(--ink-3);
    border-radius: 14px;
  }
  .drop p {
    display: flex;
    align-items: center;
    gap: 16px;
    font-size: 30px;
  }
</style>
