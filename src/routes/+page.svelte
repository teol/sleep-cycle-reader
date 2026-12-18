<script lang="ts">
  import { CheckCircle2, FileUp, LoaderCircle, TriangleAlert, X } from 'lucide-svelte';
  import { onMount, tick } from 'svelte';
  import { replaceState } from '$app/navigation';
  import * as api from '#lib/api';
  import type { DashboardResponse, SleepNight, SortKey } from '#lib/contracts';
  import { dateLabel, dateRange, daysBefore } from '#lib/format';
  import AppHeader, { views, type View } from '#lib/components/AppHeader.svelte';
  import ScopeBar from '#lib/components/ScopeBar.svelte';
  import SleepSky from '#lib/components/SleepSky.svelte';
  import Journal from '#lib/components/Journal.svelte';
  import SleepChart from '#lib/components/SleepChart.svelte';
  import MetricGallery from '#lib/components/MetricGallery.svelte';
  import WeekdayChart from '#lib/components/WeekdayChart.svelte';
  import ComparisonPanel from '#lib/components/ComparisonPanel.svelte';
  import NoteEffects from '#lib/components/NoteEffects.svelte';
  import LockScreen from '#lib/components/LockScreen.svelte';
  import FilterEditor from '#lib/components/FilterEditor.svelte';
  import SettingsDialog from '#lib/components/SettingsDialog.svelte';
  import NightPanel from '#lib/components/NightPanel.svelte';
  import Welcome from '#lib/components/Welcome.svelte';
  import { watchInactivity } from '#lib/auto-lock';
  import type { ComparisonRequest, NoteEffect, NoteEffectMetric, SleepFilters } from '#lib/filters';
  import { initializeUpdates, runUpdate, updateState } from '#lib/updates';

  let data = $state<DashboardResponse | null>(null);
  let loading = $state(true);
  let error = $state('');
  /** The database is encrypted and waits for its password. */
  let locked = $state(false);
  let from = $state('');
  let to = $state('');
  let minQuality = $state(0);
  let conditions = $state<SleepFilters>({});
  let searchDraft = $state('');
  let search = $state('');
  let preset = $state('all');
  let sort = $state<SortKey>('date');
  let order = $state<'asc' | 'desc'>('desc');
  let page = $state(1);
  let pageSize = $state(20);
  let refresh = $state(0);
  let view = $state<View>('overview');
  // Views stay mounted once opened, so drafts, scrolling and comparisons survive switching.
  let opened = $state<Record<View, boolean>>({
    overview: true,
    journal: false,
    trends: false,
    compare: false,
    effects: false,
  });
  /** Set from the note effects, to open their comparison. */
  let comparisonRequest = $state<ComparisonRequest | null>(null);
  /** Set from a night, to show the effect of one of its notes. */
  let effectsFocus = $state<{ value: string; label: string } | null>(null);
  /** The side panel shows one thing at a time: the filters, or the night `detailId`. */
  let filtersOpen = $state(false);
  let settingsOpen = $state(false);
  let searchInput = $state<HTMLInputElement>();
  let windowWidth = $state(1280);
  let dragging = $state(false);
  let opener: HTMLElement | null = null;
  let importing = $state(false);
  let importError = $state('');
  let notice = $state('');
  let noticeHeld = $state(false);
  let fileInput: HTMLInputElement;
  let importController: AbortController | undefined;
  let detailController: AbortController | undefined;
  let detailId = $state<string | null>(null);
  let detail = $state<SleepNight | null>(null);
  let detailLoading = $state(false);
  let detailError = $state('');

  let invalidDates = $derived(Boolean(from && to && from > to));
  let conditionCount = $derived(
    Object.entries(conditions).reduce((count, [key, value]) => {
      if (key === 'noteMode') return count;
      if (key === 'ranges') return count + Object.keys(value ?? {}).length;
      return count + (Array.isArray(value) ? Number(value.length > 0) : Number(Boolean(value)));
    }, 0),
  );
  let hasFilters = $derived(Boolean(from || to || minQuality || searchDraft || conditionCount));
  let emptyDatabase = $derived(data?.dataset.count === 0);
  let summary = $derived(data?.summary);
  let query = $derived.by(() => {
    const params = new URLSearchParams({
      minQuality: String(minQuality),
      search,
      sort,
      order,
      page: String(page),
      pageSize: String(pageSize),
      conditions: JSON.stringify(conditions),
    });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    return params.toString();
  });
  let rangeLabel = $derived(
    from && to
      ? dateRange(from, to)
      : from
        ? `From ${dateLabel(from, true)}`
        : to
          ? `Through ${dateLabel(to, true)}`
          : data?.dataset.firstDate && data.dataset.lastDate
            ? dateRange(data.dataset.firstDate, data.dataset.lastDate)
            : 'All nights',
  );
  let panelOpen = $derived(filtersOpen || detailId !== null);
  let narrow = $derived(windowWidth <= 1000);
  let detailIndex = $derived(data?.trend.findIndex((night) => night.id === detailId) ?? -1);

  async function loadDashboard(params: string, controller: AbortController) {
    loading = true;
    error = '';
    try {
      const result = await api.dashboard(params, controller.signal);
      if (controller.signal.aborted) return;
      data = result;
      if (result.pagination.pages > 0 && page > result.pagination.pages)
        page = result.pagination.pages;
      locked = false;
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof api.LockedError) {
        // Locked elsewhere: forget everything that was loaded before.
        if (data) location.reload();
        locked = true;
      } else {
        locked = false;
        error = cause instanceof Error ? cause.message : 'Could not load your sleep data.';
      }
    } finally {
      if (!controller.signal.aborted) loading = false;
    }
  }

  $effect(() => {
    const params = query;
    refresh;
    if (invalidDates) {
      loading = false;
      return;
    }
    const controller = new AbortController();
    void loadDashboard(params, controller);
    return () => controller.abort();
  });

  $effect(() => {
    const value = searchDraft.trim();
    const timer = setTimeout(() => {
      if (search !== value) {
        search = value;
        page = 1;
      }
    }, 300);
    return () => clearTimeout(timer);
  });

  // Re-anchor relative ranges when an import changes the dataset's latest date.
  $effect(() => {
    const latest = data?.dataset.lastDate;
    if (latest && preset !== 'all' && preset !== 'custom') {
      from = daysBefore(latest, Number(preset) - 1);
      to = latest;
    }
  });

  // A confirmation needs no answer: it leaves on its own unless someone is reading it.
  $effect(() => {
    if (!notice || noticeHeld) return;
    const timer = setTimeout(() => (notice = ''), 5000);
    return () => clearTimeout(timer);
  });

  $effect(() => () => {
    importController?.abort();
    detailController?.abort();
  });

  let locking = false;
  /** Reloading leaves no night in the memory of the page. */
  async function lock() {
    if (locking) return;
    locking = true;
    try {
      await api.protect('lock');
      location.reload();
    } catch (cause) {
      locking = false;
      throw cause;
    }
  }

  function setPreset(value: string) {
    preset = value;
    page = 1;
    if (value === 'all') {
      from = '';
      to = '';
    } else if (data?.dataset.lastDate) {
      from = daysBefore(data.dataset.lastDate, Number(value) - 1);
      to = data.dataset.lastDate;
    }
  }
  function resetFilters() {
    preset = 'all';
    from = '';
    to = '';
    minQuality = 0;
    conditions = {};
    searchDraft = '';
    search = '';
    page = 1;
  }
  function changeSort(key: SortKey) {
    order = sort === key && order === 'desc' ? 'asc' : 'desc';
    sort = key;
    page = 1;
  }
  function chooseFile() {
    if (!importing) fileInput.click();
  }
  function fileChosen(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) void importFile(file);
  }
  async function importFile(file: File) {
    if (importing) return;
    importing = true;
    importError = '';
    notice = '';
    noticeHeld = false;
    importController?.abort();
    const controller = new AbortController();
    importController = controller;
    try {
      const result = await api.import(file, controller.signal);
      if (controller.signal.aborted) return;
      const unfinished = result.unfinished
        ? ` ${result.unfinished.toLocaleString('en-US')} unfinished ${result.unfinished === 1 ? 'session' : 'sessions'} ignored.`
        : '';
      notice = `${result.inserted.toLocaleString('en-US')} ${result.inserted === 1 ? 'night' : 'nights'} imported. ${result.skipped.toLocaleString('en-US')} already present and skipped.${unfinished}`;
      page = 1;
      refresh += 1;
    } catch (cause) {
      if (!controller.signal.aborted)
        importError =
          cause instanceof Error ? cause.message : 'Import failed. Please try your CSV again.';
    } finally {
      if (!controller.signal.aborted) importing = false;
    }
  }
  async function openNight(id: string) {
    detailController?.abort();
    if (!panelOpen) opener = document.activeElement as HTMLElement | null;
    filtersOpen = false;
    detailId = id;
    detailError = '';
    const listed = data?.nights.find((night) => night.id === id);
    if (listed) {
      detail = listed;
      detailLoading = false;
      return;
    }
    // The previous night stays visible until this one arrives, so browsing does not flicker.
    detailLoading = true;
    const controller = new AbortController();
    detailController = controller;
    try {
      const night = await api.night(id, controller.signal);
      if (!controller.signal.aborted) detail = night;
    } catch (cause) {
      if (controller.signal.aborted) return;
      // Never leave the previous night above an error about this one.
      detail = null;
      detailError = cause instanceof Error ? cause.message : 'Could not open this night.';
    } finally {
      if (!controller.signal.aborted) detailLoading = false;
    }
  }
  function closeNight() {
    detailController?.abort();
    detailId = null;
    detail = null;
    detailLoading = false;
  }
  function toggleFilters() {
    if (!panelOpen) opener = document.activeElement as HTMLElement | null;
    closeNight();
    filtersOpen = !filtersOpen;
  }
  async function closePanel() {
    closeNight();
    filtersOpen = false;
    await tick();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  }
  function nightAt(index: number) {
    const id = detailIndex < 0 ? undefined : data?.trend[index]?.id;
    return id === undefined ? undefined : () => void openNight(id);
  }

  function showView(next: View) {
    if (emptyDatabase) return;
    opened[next] = true;
    view = next;
    // A note shown from a night is for this visit only.
    if (next !== 'effects') effectsFocus = null;
    if (narrow && panelOpen) void closePanel();
    if (location.hash !== `#${next}`) replaceState(`#${next}`, {});
  }

  function compareNote(note: NoteEffect, metric: NoteEffectMetric) {
    comparisonRequest = {
      label: note.label,
      filter: note.filter,
      inverseFilter: note.inverseFilter,
      metric,
    };
    showView('compare');
  }

  function showNoteEffect(tag: { value: string; label: string }) {
    effectsFocus = { ...tag };
    showView('effects');
  }

  function keydown(event: KeyboardEvent) {
    // The settings are modal and handle Escape themselves.
    if (settingsOpen) return;
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape' && panelOpen) {
      event.preventDefault();
      void closePanel();
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('input, select, textarea, [role="slider"]')) return;
    if (event.key === '/' && searchInput) {
      event.preventDefault();
      searchInput.focus();
    } else if (detailId && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      const move = nightAt(detailIndex + (event.key === 'ArrowLeft' ? -1 : 1));
      if (move) {
        event.preventDefault();
        move();
      }
    }
  }

  const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
  function dragover(event: DragEvent) {
    if (!hasFile(event)) return;
    event.preventDefault();
    dragging = !locked;
  }
  function drop(event: DragEvent) {
    if (!hasFile(event)) return;
    event.preventDefault();
    dragging = false;
    const file = event.dataTransfer?.files[0];
    if (file && !locked) void importFile(file);
  }

  // Tells the desktop menu that commands can be handled: the views and the search field only exist
  // once the first answer has arrived.
  $effect(() => {
    if (loading || 'ready' in document.documentElement.dataset) return;
    document.documentElement.dataset.ready = '';
    window.dispatchEvent(new Event('app-ready'));
  });

  onMount(() => {
    const requested = views.find((item) => `#${item.id}` === location.hash);
    if (requested) {
      opened[requested.id] = true;
      view = requested.id;
    }
    // Sent by the desktop application menu (electron/main.ts).
    const command = (event: Event) => {
      const name: unknown = (event as CustomEvent).detail;
      settingsOpen = name === 'settings' || name === 'updates';
      if (name === 'updates') void runUpdate('check');
      if (settingsOpen || locked) return;
      if (name === 'import') chooseFile();
      // Nothing behind the settings can take the focus until they have closed.
      else if (name === 'search') void tick().then(() => searchInput?.focus());
      else {
        const target = views.find((item) => item.id === name);
        if (target) showView(target.id);
      }
    };
    window.addEventListener('app-command', command);
    const stopUpdates = initializeUpdates();
    const stopWatching = watchInactivity(() => {
      if (!locked) lock().catch(() => {});
    });
    return () => {
      stopWatching();
      stopUpdates();
      window.removeEventListener('app-command', command);
    };
  });
</script>

<svelte:head>
  <title>Sleep Cycle Reader</title>
  <meta
    name="description"
    content="Explore your Sleep Cycle exports on your own computer: every night on the clock, trends, and comparisons."
  />
</svelte:head>

<svelte:window
  bind:innerWidth={windowWidth}
  onkeydown={keydown}
  ondragover={dragover}
  ondragleave={(event) => {
    if (!event.relatedTarget) dragging = false;
  }}
  ondrop={drop}
/>

<input
  bind:this={fileInput}
  hidden
  type="file"
  accept=".csv,text/csv"
  aria-label="Choose a Sleep Cycle CSV export"
  onchange={fileChosen}
  disabled={importing}
/>

<div class="app">
  <AppHeader
    {view}
    onview={showView}
    bind:search={searchDraft}
    bind:searchInput
    ready={Boolean(data && !emptyDatabase)}
    {importing}
    onimport={chooseFile}
    updateAvailable={$updateState?.supported === true &&
      ($updateState.phase === 'available' || $updateState.phase === 'ready')}
    onsettings={() => (settingsOpen = true)}
  />
  <SettingsDialog bind:open={settingsOpen} onlock={lock} />

  {#if locked}
    <LockScreen onopen={() => (refresh += 1)} />
  {:else if !data}
    <main class="loading-state">
      {#if loading}
        <p role="status"><LoaderCircle size={18} class="spin" />Opening your nights…</p>
      {:else if error}
        <div role="alert">
          <p>{error}</p>
          <button class="btn-plain" onclick={() => (refresh += 1)}>Try again</button>
        </div>
      {/if}
    </main>
  {:else if emptyDatabase || !summary}
    <main class="view"><Welcome {importing} onimport={chooseFile} /></main>
  {:else}
    <ScopeBar
      {preset}
      onpreset={setPreset}
      bind:from
      bind:to
      bind:minQuality
      ondates={() => {
        preset = 'custom';
        page = 1;
      }}
      onquality={() => (page = 1)}
      hasDates={Boolean(data.dataset.lastDate)}
      {rangeLabel}
      {invalidDates}
      {conditionCount}
      {filtersOpen}
      onfilters={toggleFilters}
      {hasFilters}
      onreset={resetFilters}
      count={summary.count}
      total={data.dataset.count}
      {loading}
      stale={!loading && (invalidDates || Boolean(error))}
    />
    <div class="workspace" class:with-panel={panelOpen}>
      <main inert={narrow && panelOpen}>
        {#if summary.count === 0 && view !== 'compare' && view !== 'effects'}
          <div class="no-results">
            <h1 class="display">No nights match.</h1>
            <p>Try a wider date range, a lower quality, or another search.</p>
            <button class="btn-fill" onclick={resetFilters}>Reset filters</button>
          </div>
        {/if}
        {#if opened.overview && summary.count > 0}
          <div class="view" hidden={view !== 'overview'} aria-busy={loading}>
            <SleepSky
              points={data.trend}
              {summary}
              filtered={summary.count !== data.dataset.count}
              openId={detailId}
              onopen={openNight}
            />
          </div>
        {/if}
        {#if opened.journal && summary.count > 0}
          <div class="view" hidden={view !== 'journal'}>
            <Journal
              {data}
              {loading}
              {sort}
              {order}
              onsort={changeSort}
              bind:page
              bind:pageSize
              openId={detailId}
              onopen={openNight}
            />
          </div>
        {/if}
        {#if opened.trends && summary.count > 0}
          <div class="view" hidden={view !== 'trends'} aria-busy={loading}>
            <div class="trends">
              <h1 class="view-title">Trends</h1>
              <div class="long-run">
                <SleepChart points={data.trend} />
                <WeekdayChart points={data.weekdays} />
              </div>
              <MetricGallery points={data.trend} openId={detailId} onopen={openNight} />
              <p class="note">
                The 8-hour target is a personal goal, not medical advice. Look at many nights rather
                than one score.
              </p>
            </div>
          </div>
        {/if}
        {#if opened.compare}
          <div class="view" id="view-compare" hidden={view !== 'compare'}>
            <ComparisonPanel
              {query}
              {refresh}
              active={view === 'compare'}
              request={comparisonRequest}
              onrequestapplied={() => (comparisonRequest = null)}
            />
          </div>
        {/if}
        {#if opened.effects}
          <div class="view" id="view-effects" hidden={view !== 'effects'}>
            <NoteEffects
              {query}
              {refresh}
              active={view === 'effects'}
              onopen={compareNote}
              focus={effectsFocus}
            />
          </div>
        {/if}
      </main>

      <aside hidden={!panelOpen} aria-label={filtersOpen ? 'Filters' : 'Night details'}>
        <div id="filters-panel" class="filters" hidden={!filtersOpen}>
          <header>
            <h2>Filters</h2>
            <button
              class="icon-button"
              aria-label="Close filters"
              title="Close (Esc)"
              onclick={closePanel}><X size={17} /></button
            >
          </header>
          <div class="filters-body">
            <FilterEditor
              value={conditions}
              onchange={(filters) => {
                conditions = filters;
                page = 1;
              }}
              {query}
              {refresh}
              standalone
              active={filtersOpen}
              idPrefix="global"
            />
          </div>
        </div>
        {#if detailId}
          <NightPanel
            night={detail}
            date={data.trend[detailIndex]?.date}
            loading={detailLoading}
            error={detailError}
            onclose={closePanel}
            onretry={() => detailId && openNight(detailId)}
            onprevious={nightAt(detailIndex - 1)}
            onnext={nightAt(detailIndex + 1)}
            onnote={showNoteEffect}
          />
        {/if}
      </aside>
    </div>
  {/if}

  <div class="messages">
    {#if error && data}
      <div class="message danger" role="alert">
        <TriangleAlert size={17} />
        <p>{error} Your previous results are still shown.</p>
        <button class="text-button" onclick={() => (refresh += 1)}>Try again</button>
      </div>
    {/if}
    {#if importError}
      <div class="message danger" role="alert">
        <TriangleAlert size={17} />
        <p>{importError}</p>
        <button class="text-button" onclick={chooseFile} disabled={importing}
          >Choose another file</button
        >
        <button
          class="icon-button"
          aria-label="Dismiss import error"
          onclick={() => (importError = '')}><X size={15} /></button
        >
      </div>
    {/if}
    {#if notice}
      <div
        class="message"
        role="status"
        onpointerenter={() => (noticeHeld = true)}
        onpointerleave={() => (noticeHeld = false)}
      >
        <CheckCircle2 size={17} />
        <p>{notice}</p>
        <button
          class="icon-button"
          aria-label="Dismiss import confirmation"
          onclick={() => (notice = '')}><X size={15} /></button
        >
      </div>
    {/if}
  </div>

  {#if dragging}
    <div class="drop" aria-hidden="true">
      <p class="display"><FileUp size={30} strokeWidth={1.5} />Drop to import your nights</p>
    </div>
  {/if}
</div>

<style>
  .app {
    --tabs: 0px;
    display: flex;
    flex-direction: column;
    height: 100dvh;
    padding-bottom: var(--tabs);
  }
  .workspace {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
    border-top: 1px solid var(--line);
  }
  .with-panel {
    grid-template-columns: minmax(0, 1fr) 372px;
  }
  main {
    position: relative;
    min-width: 0;
    min-height: 0;
    height: 100%;
  }
  .view {
    height: 100%;
    overflow: auto;
  }
  main.view {
    flex: 1;
    height: auto;
  }
  .loading-state {
    flex: 1;
    display: grid;
    place-items: center;
    color: var(--ink-2);
  }
  .loading-state p {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }
  .trends {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 14px var(--gutter) 22px;
  }
  .long-run {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 270px;
    gap: 12px 52px;
    /* Leaves the controls of the measurements in sight below, as an invitation to scroll. */
    min-height: calc(100dvh - var(--tabs) - var(--header) - 160px);
    padding-bottom: 12px;
  }
  .note {
    color: var(--ink-3);
    font-size: 12px;
  }
  .no-results {
    display: grid;
    justify-items: start;
    gap: 14px;
    padding: 14vh max(var(--gutter), 8vw);
    color: var(--ink-2);
  }
  .no-results h1 {
    color: var(--ink);
    font-size: 40px;
  }
  aside {
    --editor-bg: var(--surface);
    min-width: 0;
    min-height: 0;
    height: 100%;
    background: var(--surface);
    border-left: 1px solid var(--line);
  }
  .filters {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .filters header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 10px 20px;
  }
  .filters h2 {
    font-size: 15px;
    font-weight: 650;
  }
  .filters-body {
    flex: 1;
    overflow-y: auto;
    padding: 0 20px;
    /* Keeps focused controls above the sticky actions of the editor. */
    scroll-padding-bottom: 70px;
  }
  .messages {
    position: fixed;
    z-index: 20;
    /* The side panel and its actions sit on the right. */
    left: 12px;
    bottom: calc(var(--tabs) + 12px);
    display: grid;
    gap: 8px;
    width: max-content;
    max-width: min(560px, calc(100vw - 24px));
  }
  .message {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 6px 8px 6px 16px;
    border-radius: 10px;
    background: var(--fill);
    box-shadow: var(--shadow);
    color: var(--on-fill);
    animation: rise 0.2s ease-out;
  }
  .message > :global(svg) {
    flex: none;
  }
  .message :is(button, button:hover) {
    color: inherit;
    background: none;
  }
  .message .text-button {
    flex: none;
  }
  .message.danger {
    background: var(--danger-soft);
    color: var(--ink);
  }
  .message.danger > :global(svg) {
    color: var(--danger);
  }
  @keyframes rise {
    from {
      transform: translateY(10px);
      opacity: 0;
    }
  }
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
  @media (max-width: 1000px) {
    .with-panel {
      grid-template-columns: minmax(0, 1fr);
    }
    aside {
      position: fixed;
      z-index: 10;
      inset: var(--header) 0 var(--tabs) auto;
      width: min(400px, 100vw);
      height: auto;
      border-top: 1px solid var(--line);
      box-shadow: var(--shadow);
    }
    .long-run {
      grid-template-columns: minmax(0, 1fr);
      min-height: 0;
    }
  }
  @media (max-width: 760px) {
    .app {
      --tabs: 54px;
    }
    aside {
      width: 100vw;
      border-left: 0;
    }
  }
</style>
