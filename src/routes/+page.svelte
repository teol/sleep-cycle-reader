<script lang="ts">
  import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    ArrowUpRight,
    GitCompareArrows,
    BookOpen,
    CalendarDays,
    Check,
    CheckCircle2,
    ChevronLeft,
    ChevronRight,
    Clock3,
    FileUp,
    Flower2,
    LayoutDashboard,
    LoaderCircle,
    LockKeyhole,
    Moon,
    Plus,
    Search,
    ShieldCheck,
    SlidersHorizontal,
    Sparkles,
    Target,
    TrendingUp,
    Upload,
    X,
  } from 'lucide-svelte';
  import * as api from '#lib/api';
  import type { DashboardResponse, SleepNight, SortKey } from '#lib/contracts';
  import { clock, dateLabel, dateRange, daysBefore, duration, numberLabel } from '#lib/format';
  import SleepChart from '#lib/components/SleepChart.svelte';
  import WeekdayChart from '#lib/components/WeekdayChart.svelte';
  import NightDialog from '#lib/components/NightDialog.svelte';
  import ThemeToggle from '#lib/components/ThemeToggle.svelte';
  import FilterEditor from '#lib/components/FilterEditor.svelte';
  import ComparisonPanel from '#lib/components/ComparisonPanel.svelte';
  import type { SleepFilters } from '#lib/filters';

  let data = $state<DashboardResponse | null>(null);
  let loading = $state(true);
  let error = $state('');
  let from = $state('');
  let to = $state('');
  let minQuality = $state(0);
  let conditions = $state<SleepFilters>({});
  let advancedOpen = $state(false);
  let searchDraft = $state('');
  let search = $state('');
  let preset = $state('all');
  let sort = $state<SortKey>('date');
  let order = $state<'asc' | 'desc'>('desc');
  let page = $state(1);
  let pageSize = $state(10);
  let refresh = $state(0);
  let section = $state('overview');
  let importing = $state(false);
  let importError = $state('');
  let notice = $state('');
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
            : 'Your whole sleep story',
  );
  const presets = [
    { value: 'all', label: 'All time' },
    { value: '30', label: 'Last 30 days' },
    { value: '90', label: 'Last 90 days' },
    { value: '365', label: 'Last year' },
  ];
  const columns: { key: SortKey; label: string }[] = [
    { key: 'date', label: 'Wake date' },
    { key: 'quality', label: 'Quality' },
    { key: 'asleep', label: 'Time asleep' },
    { key: 'inBed', label: 'In bed' },
    { key: 'regularity', label: 'Regularity' },
    { key: 'snoring', label: 'Snoring' },
  ];

  async function loadDashboard(params: string, controller: AbortController) {
    loading = true;
    error = '';
    try {
      const result = await api.dashboard(params, controller.signal);
      if (controller.signal.aborted) return;
      data = result;
      if (result.pagination.pages > 0 && page > result.pagination.pages)
        page = result.pagination.pages;
    } catch (cause) {
      if (!controller.signal.aborted)
        error = cause instanceof Error ? cause.message : 'Could not load your sleep data.';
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

  $effect(() => () => {
    importController?.abort();
    detailController?.abort();
  });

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
  async function importFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || importing) return;
    importing = true;
    importError = '';
    notice = '';
    importController?.abort();
    const controller = new AbortController();
    importController = controller;
    try {
      const result = await api.import(file, controller.signal);
      if (controller.signal.aborted) return;
      const unfinished = result.unfinished
        ? ` ${result.unfinished.toLocaleString('en-US')} unfinished ${result.unfinished === 1 ? 'session' : 'sessions'} ignored.`
        : '';
      notice = `${result.inserted.toLocaleString('en-US')} ${result.inserted === 1 ? 'night' : 'nights'} imported. ${result.skipped.toLocaleString('en-US')} already present and skipped.${unfinished} Your sleep story is up to date.`;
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
    detailId = id;
    detailError = '';
    detail = data?.nights.find((night) => night.id === id) ?? null;
    detailLoading = !detail;
    if (detail) return;
    const controller = new AbortController();
    detailController = controller;
    try {
      const night = await api.night(id, controller.signal);
      if (!controller.signal.aborted) detail = night;
    } catch (cause) {
      if (!controller.signal.aborted)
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
</script>

<svelte:head>
  <title>Stillmoon — Your sleep, in perspective</title>
  <meta
    name="description"
    content="A quiet, local-first space to explore your Sleep Cycle exports. Discover your sleep rhythm, reflect on your nights, and keep your data yours."
  />
</svelte:head>

<a href="#main" class="skip-link">Skip to dashboard</a>
<input
  bind:this={fileInput}
  class="file-input-hidden"
  type="file"
  tabindex="-1"
  accept=".csv,text/csv"
  aria-label="Choose a Sleep Cycle CSV export"
  onchange={importFile}
  disabled={importing}
/>
<div class="app-shell">
  <aside class="sidebar" aria-label="Main navigation">
    <a
      class="brand"
      href="#overview"
      onclick={() => (section = 'overview')}
      aria-label="Stillmoon overview"
      ><span class="brand-symbol"
        ><Moon size={26} strokeWidth={1.6} /><span class="brand-star">✦</span></span
      ><span>stillmoon<span class="brand-caption">A LITTLE MORE REST.</span></span></a
    >
    <div class="sidebar-label">YOUR SPACE</div>
    <nav class="nav-links">
      <a
        href="#overview"
        class:active={section === 'overview'}
        aria-current={section === 'overview' ? 'location' : undefined}
        onclick={() => (section = 'overview')}
        ><LayoutDashboard size={19} /><span>Overview</span>{#if section === 'overview'}<span
            class="nav-active-dot"
          ></span>{/if}</a
      >
      <a
        href={data?.summary.count ? '#journal' : '#overview'}
        class:active={section === 'journal'}
        aria-current={section === 'journal' ? 'location' : undefined}
        onclick={() => (section = data?.summary.count ? 'journal' : 'overview')}
        ><BookOpen size={19} /><span>Sleep journal</span>{#if section === 'journal'}<span
            class="nav-active-dot"
          ></span>{/if}</a
      >
      <a
        href={data?.summary.count ? '#trends' : '#overview'}
        class:active={section === 'trends'}
        aria-current={section === 'trends' ? 'location' : undefined}
        onclick={() => (section = data?.summary.count ? 'trends' : 'overview')}
        ><TrendingUp size={19} /><span>Trends & rhythms</span>{#if section === 'trends'}<span
            class="nav-active-dot"
          ></span>{/if}</a
      >
      <a
        href={data?.dataset.count ? '#compare' : '#overview'}
        class:active={section === 'compare'}
        aria-current={section === 'compare' ? 'location' : undefined}
        onclick={() => (section = data?.dataset.count ? 'compare' : 'overview')}
        ><GitCompareArrows size={19} /><span>Compare conditions</span
        >{#if section === 'compare'}<span class="nav-active-dot"></span>{/if}</a
      >
    </nav>
    <div class="sidebar-bottom">
      <div class="rest-card">
        <span class="rest-art"><Moon size={33} strokeWidth={1.2} /><Sparkles size={19} /></span>
        <div class="eyebrow">SMALL STEPS, SOFTER NIGHTS</div>
        <h3>Make room for rest.</h3>
        <p>
          Your nightly target is <strong>8 hours</strong>. Progress is a pattern, not a perfect
          night.
        </p>
        <span class="target-chip"><Target size={13} /> A personal target, not medical advice</span>
      </div>
      <div class="sidebar-privacy">
        <ShieldCheck size={19} />
        <div>
          <strong>Just you and your data.</strong><span>Stored locally. Never in the cloud.</span>
        </div>
      </div>
      <span class="sidebar-footnote">A quieter way to understand your sleep.</span>
    </div>
  </aside>

  <main id="main" class="main-content">
    <div class="topbar">
      <span class="topbar-note"
        ><span class="tiny-sparkle">✧</span>A little awareness goes a long way.</span
      >
      <div class="topbar-actions">
        <ThemeToggle />
        <span class="local-badge"><span></span>Local only <LockKeyhole size={12} /></span><button
          class="button primary import-button"
          onclick={() => fileInput.click()}
          disabled={importing}
          >{#if importing}<LoaderCircle size={16} class="spin" />Importing…{:else}<Plus
              size={17}
            />Import sleep data{/if}</button
        >
      </div>
    </div>

    <section id="overview" class="overview-section" aria-labelledby="page-title">
      <header class="page-heading">
        <div>
          <div class="eyebrow">REST. REFLECT. REPEAT.</div>
          <h1 id="page-title">Your nights, in perspective<span>.</span></h1>
          <p>A thoughtful look at your sleep. A little insight for the days ahead.</p>
        </div>
        <span class="heading-moon" aria-hidden="true"
          ><Moon size={49} strokeWidth={1} /><Sparkles size={23} strokeWidth={1.2} /></span
        >
      </header>

      {#if notice}<div class="notice success" role="status">
          <CheckCircle2 size={19} /><span>{notice}</span><button
            class="icon-button"
            aria-label="Dismiss import confirmation"
            onclick={() => (notice = '')}><X size={16} /></button
          >
        </div>{/if}
      {#if importError}<div class="notice danger" role="alert">
          <FileUp size={19} /><span>{importError}</span><button
            class="text-button"
            onclick={() => fileInput.click()}
            disabled={importing}>Choose another file</button
          ><button
            class="icon-button"
            aria-label="Dismiss import error"
            onclick={() => (importError = '')}><X size={16} /></button
          >
        </div>{/if}
      {#if error}<div class="notice danger" role="alert">
          <span
            >{error}
            {data ? 'Your previous results are still shown.' : ''}</span
          ><button class="button secondary small" onclick={() => (refresh += 1)}>Try again</button>
        </div>{/if}

      {#if !emptyDatabase}
        <section class="filter-panel" aria-label="Filter sleep data">
          <div class="filter-top">
            <div class="preset-tabs" aria-label="Date range presets">
              {#each presets as item}<button
                  class:chosen={preset === item.value}
                  aria-pressed={preset === item.value}
                  disabled={item.value !== 'all' && !data?.dataset.lastDate}
                  onclick={() => setPreset(item.value)}>{item.label}</button
                >{/each}
            </div>
            <span class="range-context"><CalendarDays size={14} />{rangeLabel}</span>
          </div>
          <div class="filter-fields">
            <label class="filter-field date-field"
              ><span>From</span><input
                type="date"
                aria-label="From wake date"
                bind:value={from}
                onchange={() => {
                  preset = 'custom';
                  page = 1;
                }}
              /></label
            >
            <span class="date-separator">—</span>
            <label class="filter-field date-field"
              ><span>To</span><input
                type="date"
                aria-label="To wake date"
                bind:value={to}
                onchange={() => {
                  preset = 'custom';
                  page = 1;
                }}
                aria-invalid={invalidDates}
                aria-describedby={invalidDates ? 'date-error' : undefined}
              /></label
            >
            <label class="filter-field quality-field"
              ><span><SlidersHorizontal size={13} />Min. quality</span><select
                bind:value={minQuality}
                onchange={() => (page = 1)}
                ><option value={0}>Any quality</option><option value={50}>50% and above</option
                ><option value={60}>60% and above</option><option value={70}>70% and above</option
                ><option value={80}>80% and above</option><option value={90}>90% and above</option
                ></select
              ></label
            >
            <label class="search-field"
              ><Search size={17} /><input
                type="search"
                placeholder="Search notes or city…"
                aria-label="Search sleep notes or city"
                maxlength="200"
                bind:value={searchDraft}
              />{#if searchDraft}<button
                  class="icon-button"
                  aria-label="Clear search"
                  onclick={() => (searchDraft = '')}><X size={14} /></button
                >{/if}</label
            >
            {#if hasFilters}<button class="text-button reset-button" onclick={resetFilters}
                >Reset</button
              >{/if}
          </div>
          {#if invalidDates}<p id="date-error" class="field-error" role="alert">
              Start date must be on or before end date. Your previous results are still shown.
            </p>{/if}
          {#if data}
            <details class="advanced-filters" bind:open={advancedOpen}>
              <summary
                ><SlidersHorizontal size={15} />Advanced filters
                <span
                  >{conditionCount
                    ? `${conditionCount} active`
                    : 'Notes, cities, weather & measurements'}</span
                >
              </summary>
              <FilterEditor
                value={conditions}
                onchange={(filters) => {
                  conditions = filters;
                  page = 1;
                }}
                options={data.options}
                idPrefix="global"
              />
            </details>
          {/if}
          <div class="filter-footnote">
            <span>All dates are based on when you woke up.</span><span
              >{preset !== 'all' && preset !== 'custom'
                ? 'Relative to the latest night in your export, not today.'
                : 'Your data. Your timeline.'}</span
            >
          </div>
        </section>
      {/if}

      {#if loading && !data}
        <div class="initial-loading" role="status">
          <span class="loading loading-spinner"></span>
          <h2>Finding your rhythm…</h2>
          <p>Bringing your sleep story into focus.</p>
        </div>
      {:else if emptyDatabase}
        <div class="empty-welcome panel">
          <div class="welcome-moon">
            <Moon size={43} strokeWidth={1.3} /><Sparkles size={23} />
          </div>
          <div class="eyebrow">EVERY GOOD NIGHT HAS A STORY</div>
          <h2>Let’s start with yours.</h2>
          <p>
            Bring your Sleep Cycle history into a quieter space.<br />See your patterns, revisit
            your nights, and make a little room for rest.
          </p>
          <button class="button primary" onclick={() => fileInput.click()} disabled={importing}
            >{#if importing}<LoaderCircle size={17} class="spin" />Importing your nights…{:else}<Upload
                size={17}
              />Import your Sleep Cycle CSV{/if}</button
          >
          <div class="import-steps">
            <div>
              <span>1</span><strong>Export your history</strong>
              <p>In Sleep Cycle, find the option to export your complete sleep data.</p>
            </div>
            <div>
              <span>2</span><strong>Choose the CSV file</strong>
              <p>Upload the original export. Your data stays on this local instance.</p>
            </div>
            <div>
              <span>3</span><strong>Find your rhythm</strong>
              <p>Explore your history. Import again anytime; duplicates are skipped.</p>
            </div>
          </div>
          <span class="welcome-privacy"
            ><ShieldCheck size={14} />No accounts. No tracking. Just your nights.</span
          >
        </div>
      {:else if data}
        <div class="results-status" role="status">
          <span
            >{#if loading}<LoaderCircle size={13} class="spin" />Updating your view…{:else if invalidDates || error}<span
                class="status-dot warning"
              ></span>Previous results — adjust filters or retry{:else}<span class="status-dot"
              ></span>{summary?.count.toLocaleString('en-US')}
              {summary?.count === 1 ? 'night' : 'nights'} in view
              <span class="status-divider">/</span>
              {data.dataset.count.toLocaleString('en-US')} in your story{/if}</span
          ><span class="summary-scope">Every insight reflects your full filtered history</span>
        </div>
        {#if data.summary.count === 0}
          <div class="no-results panel">
            <Search size={31} strokeWidth={1.3} />
            <h2>No nights in this view.</h2>
            <p>Try a wider date range, a lower quality threshold, or another search.</p>
            <button class="button primary" onclick={resetFilters}>Reset filters</button>
          </div>
        {:else}
          <div class="kpi-grid" aria-busy={loading}>
            <article class="kpi-card">
              <div class="kpi-label">
                Average time asleep<span class="kpi-icon lavender"><Moon size={19} /></span>
              </div>
              <div class="kpi-value">
                {#if summary?.averageAsleep != null}{duration(summary.averageAsleep)}{:else}—<span
                    class="sr-only">Not recorded</span
                  >{/if}
              </div>
              <div class="kpi-bottom">
                <span class="mini-line violet-line"></span><span
                  >Of your <strong>8h nightly target</strong></span
                >
              </div>
            </article>
            <article class="kpi-card">
              <div class="kpi-label">
                Average sleep quality<span class="kpi-icon green"><Sparkles size={19} /></span>
              </div>
              <div class="kpi-value">
                {#if summary?.averageQuality != null}{numberLabel(summary.averageQuality)}<span
                    class="value-unit">%</span
                  >{:else}—<span class="sr-only">Not recorded</span>{/if}
              </div>
              <div class="kpi-bottom">
                <span class="quality-meter"
                  ><i style={`width:${summary?.averageQuality ?? 0}%`}></i></span
                ><span>Sleep Cycle score</span>
              </div>
            </article>
            <article class="kpi-card">
              <div class="kpi-label">
                Sleep efficiency<span class="kpi-icon peach"><Flower2 size={20} /></span>
              </div>
              <div class="kpi-value">
                {#if summary?.efficiency != null}{numberLabel(summary.efficiency)}<span
                    class="value-unit">%</span
                  >{:else}—<span class="sr-only">Not recorded</span>{/if}
              </div>
              <div class="kpi-bottom">
                <Clock3 size={13} /><span>Time asleep / time in bed</span>
              </div>
            </article>
            <article class="kpi-card">
              <div class="kpi-label">
                Nights at your target<span class="kpi-icon blue"><Target size={19} /></span>
              </div>
              <div class="kpi-value">
                {numberLabel(summary?.goalNights)}<span class="value-unit nights-unit">
                  / {numberLabel(summary?.count)}</span
                >
              </div>
              <div class="kpi-bottom">
                <Check size={14} /><span>Nights with <strong>8h or more</strong> asleep</span>
              </div>
            </article>
          </div>
          <section id="trends" class="trends-section" aria-label="Sleep trends" aria-busy={loading}>
            <SleepChart points={data.trend} /><WeekdayChart points={data.weekdays} />
          </section>
          <div class="gentle-note">
            <span class="gentle-note-icon"><Sparkles size={19} /></span>
            <p>
              <strong>Better rest starts with noticing.</strong> Look for patterns across many nights,
              not a single score. Your 8-hour goal is a personal target, not medical guidance.
            </p>
            <span class="note-decoration" aria-hidden="true">✧</span>
          </div>

          <section
            id="journal"
            class="panel journal-panel"
            aria-labelledby="journal-title"
            aria-busy={loading}
          >
            <div class="panel-heading journal-heading">
              <div>
                <div class="eyebrow">ONE NIGHT AT A TIME</div>
                <h2 id="journal-title">Your sleep journal</h2>
                <p>The details behind your rhythm. Select a night to take a closer look.</p>
              </div>
              <span class="journal-count"
                ><BookOpen size={14} />{data.pagination.total.toLocaleString('en-US')} nights</span
              >
            </div>
            <!-- svelte-ignore a11y_no_noninteractive_tabindex (The scrollable table must be focusable for keyboard scrolling.) -->
            <div
              class="table-scroll"
              tabindex="0"
              role="region"
              aria-label="Sleep journal table, scroll horizontally on small screens"
            >
              <table class="sleep-table">
                <caption class="sr-only"
                  >Sleep nights matching your filters. Sort using column headings. Open a date to
                  see all night details.</caption
                ><thead
                  ><tr
                    >{#each columns as column}<th
                        scope="col"
                        aria-sort={sort === column.key
                          ? order === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none'}
                        ><button onclick={() => changeSort(column.key)}
                          >{column.label}{#if sort === column.key}{#if order === 'desc'}<ArrowDown
                                size={13}
                              />{:else}<ArrowUp size={13} />{/if}{:else}<ArrowUpDown
                              size={12}
                            />{/if}</button
                        ></th
                      >{/each}<th scope="col" class="notes-heading">Notes / city</th><th scope="col"
                      ><span class="sr-only">Open details</span></th
                    ></tr
                  ></thead
                ><tbody
                  >{#each data.nights as night (night.id)}<tr
                      ><td
                        ><button class="date-link" onclick={() => openNight(night.id)}
                          ><span>{dateLabel(night.date)}</span><small
                            >{night.date.slice(0, 4)}<span> · </span>{clock(night.wakeTime)}</small
                          ></button
                        ></td
                      ><td
                        ><span
                          class="quality-pill"
                          class:quality-high={night.quality >= 80}
                          class:quality-mid={night.quality >= 60 && night.quality < 80}
                          class:quality-low={night.quality < 60}><span></span>{night.quality}%</span
                        ></td
                      ><td class="duration-cell"
                        >{duration(night.asleep)}{#if night.asleep >= 28800}<span
                            class="goal-check"
                            title="Reached the 8-hour target"
                            ><Check size={12} /><span class="sr-only">8-hour target reached</span
                            ></span
                          >{/if}</td
                      ><td>{duration(night.inBed)}</td><td
                        >{night.regularity == null
                          ? '—'
                          : `${night.regularity}%`}{#if night.regularity == null}<span
                            class="sr-only">Not recorded</span
                          >{/if}</td
                      ><td>{duration(night.snoring)}</td><td class="notes-cell"
                        ><span title={night.notes || night.city || 'No notes or city recorded'}
                          >{night.notes || night.city || '—'}</span
                        >{#if night.notes && night.city}<small>{night.city}</small>{/if}</td
                      ><td
                        ><button
                          class="icon-button row-open"
                          aria-label={`View night of ${dateLabel(night.date, true)}`}
                          onclick={() => openNight(night.id)}><ArrowUpRight size={17} /></button
                        ></td
                      ></tr
                    >{/each}</tbody
                >
              </table>
            </div>
            <div class="table-footer">
              <span
                >Showing <strong
                  >{data.pagination.total
                    ? (data.pagination.page - 1) * data.pagination.pageSize + 1
                    : 0}–{Math.min(
                    data.pagination.page * data.pagination.pageSize,
                    data.pagination.total,
                  )}</strong
                >
                of {data.pagination.total.toLocaleString('en-US')} nights</span
              >
              <div class="pagination">
                <label
                  >Rows <select
                    bind:value={pageSize}
                    onchange={() => (page = 1)}
                    aria-label="Nights per page"
                    ><option value={10}>10</option><option value={20}>20</option><option value={50}
                      >50</option
                    ></select
                  ></label
                ><button
                  class="icon-button"
                  disabled={loading || page <= 1}
                  aria-label="Previous page"
                  onclick={() => (page -= 1)}><ChevronLeft size={16} /></button
                ><span class="page-number"
                  >{data.pagination.page}
                  <span>/ {Math.max(1, data.pagination.pages)}</span></span
                ><button
                  class="icon-button"
                  disabled={loading || page >= data.pagination.pages}
                  aria-label="Next page"
                  onclick={() => (page += 1)}><ChevronRight size={16} /></button
                >
              </div>
            </div>
          </section>
        {/if}
        {#if data.dataset.count > 0}
          <ComparisonPanel {query} options={data.options} {refresh} />
        {/if}
      {/if}
    </section>
    <footer class="page-footer">
      <span><Moon size={13} />Made for more mindful mornings.</span><span
        >Missing metrics mean “not recorded,” not zero. <span class="footer-dot">·</span> All times stay
        as exported.</span
      >
    </footer>
  </main>
</div>
{#if detailId}<NightDialog
    night={detail}
    loading={detailLoading}
    error={detailError}
    onclose={closeNight}
    onretry={() => detailId && openNight(detailId)}
  />{/if}

<style>
  .advanced-filters {
    margin-top: 14px;
    border-top: 1px solid var(--border);
    padding-top: 12px;
  }
  .advanced-filters > summary {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    color: var(--violet);
    font-size: 12px;
    font-weight: 600;
    list-style: none;
  }
  .advanced-filters > summary::after {
    content: '+';
    margin-left: auto;
    font-size: 18px;
  }
  .advanced-filters[open] > summary::after {
    content: '−';
  }
  .advanced-filters > summary > span {
    color: var(--muted);
    font-size: 10px;
    font-weight: 400;
  }
  .advanced-filters[open] > summary {
    margin-bottom: 18px;
  }
  @media (max-width: 700px) {
    .advanced-filters > summary {
      flex-wrap: wrap;
      min-height: 36px;
    }
    .advanced-filters > summary > span {
      font-size: 9px;
    }
  }
</style>
