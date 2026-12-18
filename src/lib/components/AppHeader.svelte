<script lang="ts" module>
  export const views = [
    { id: 'overview', label: 'Overview' },
    { id: 'journal', label: 'Journal' },
    { id: 'trends', label: 'Trends' },
    { id: 'compare', label: 'Compare' },
    { id: 'effects', label: 'Effects' },
  ] as const;
  export type View = (typeof views)[number]['id'];
</script>

<script lang="ts">
  import {
    BookOpen,
    ChartSpline,
    FileUp,
    GitCompareArrows,
    LoaderCircle,
    MoonStar,
    Search,
    Settings,
    Tags,
    X,
  } from 'lucide-svelte';
  import ThemeToggle from './ThemeToggle.svelte';

  let {
    view,
    onview,
    search = $bindable(),
    searchInput = $bindable(),
    ready,
    importing,
    onimport,
    updateAvailable,
    onsettings,
  }: {
    view: View;
    onview: (view: View) => void;
    search: string;
    searchInput: HTMLInputElement | undefined;
    /** False until nights exist: there is nothing to browse or search before the first import. */
    ready: boolean;
    importing: boolean;
    onimport: () => void;
    updateAvailable: boolean;
    onsettings: () => void;
  } = $props();

  const icons = {
    overview: MoonStar,
    journal: BookOpen,
    trends: ChartSpline,
    compare: GitCompareArrows,
    effects: Tags,
  };
</script>

<!-- Doubles as the desktop title bar: the empty areas drag the window. -->
<header class="bar">
  {#if ready}
    <nav aria-label="Views">
      {#each views as item (item.id)}
        {@const Icon = icons[item.id]}
        <a
          href={`#${item.id}`}
          aria-current={view === item.id ? 'page' : undefined}
          onclick={(event) => {
            event.preventDefault();
            onview(item.id);
          }}
        >
          <Icon size={15} aria-hidden="true" />{item.label}
        </a>
      {/each}
    </nav>
    <label class="search">
      <Search size={14} aria-hidden="true" />
      <input
        bind:this={searchInput}
        bind:value={search}
        class="control"
        type="search"
        placeholder="Search notes or city"
        aria-label="Search sleep notes or city"
        maxlength="200"
      />
      {#if search}
        <button type="button" aria-label="Clear search" onclick={() => (search = '')}>
          <X size={13} />
        </button>
      {/if}
    </label>
  {/if}
  <div class="end">
    <ThemeToggle />
    <button
      class="icon-button settings"
      class:badge={updateAvailable}
      aria-label={updateAvailable ? 'Settings, update available' : 'Settings'}
      title={updateAvailable ? 'Settings: update available' : 'Settings'}
      onclick={onsettings}
    >
      <Settings size={16} aria-hidden="true" />
    </button>
    {#if ready}
      <button class="btn-fill" aria-label="Import" onclick={onimport} disabled={importing}>
        {#if importing}<LoaderCircle size={15} class="spin" />{:else}<FileUp size={15} />{/if}
        <span class="import-label">{importing ? 'Importing…' : 'Import'}</span>
      </button>
    {/if}
  </div>
</header>

<style>
  .bar {
    display: flex;
    align-items: center;
    gap: 14px;
    height: var(--header);
    /* Window Controls Overlay: stay clear of the traffic lights or the Windows caption buttons. */
    padding-left: max(var(--gutter), calc(env(titlebar-area-x, 0px) + 14px));
    --captions: calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw));
    padding-right: max(16px, calc(var(--captions) + 12px));
    background: var(--paper);
    user-select: none;
    -webkit-app-region: drag;
  }
  .bar :global(:is(a, button, input, label)) {
    -webkit-app-region: no-drag;
  }
  nav {
    display: flex;
    gap: 2px;
  }
  nav a {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 11px;
    border-radius: 7px;
    color: var(--ink-2);
    font-weight: 550;
  }
  nav a:hover {
    color: var(--ink);
    background: var(--sunken);
  }
  nav a[aria-current] {
    color: var(--ink);
    background: var(--sunken);
  }
  .search {
    position: relative;
    display: flex;
    align-items: center;
    flex: 0 1 230px;
    min-width: 0;
    margin-left: auto;
    color: var(--ink-3);
  }
  .search > :global(svg) {
    position: absolute;
    left: 9px;
    pointer-events: none;
  }
  .search input {
    width: 100%;
    padding: 0 28px;
  }
  .search input::-webkit-search-cancel-button {
    display: none;
  }
  .search button {
    position: absolute;
    right: 3px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 5px;
    cursor: pointer;
  }
  .search button:hover {
    color: var(--ink);
  }
  .end {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .settings {
    position: relative;
  }
  .badge::after {
    content: '';
    position: absolute;
    top: 4px;
    right: 4px;
    width: 8px;
    height: 8px;
    border: 1.5px solid var(--paper);
    border-radius: 50%;
    background: var(--danger);
  }
  .end:only-child {
    margin-left: auto;
  }
  @media (max-width: 460px) {
    .import-label {
      display: none;
    }
    .end {
      gap: 2px;
    }
    .settings {
      width: 30px;
    }
    .end :global(.theme label) {
      width: 24px;
    }
  }
  /* Just before that, caption buttons would leave no room to type in the search field. */
  @media (min-width: 761px) and (max-width: 900px) {
    .import-label {
      display: none;
    }
  }
  /* Five views leave little room for the search field until the window is wider. */
  @media (min-width: 761px) and (max-width: 960px) {
    nav a > :global(svg) {
      display: none;
    }
  }
  @media (min-width: 761px) and (max-width: 1000px) {
    nav a {
      padding: 0 6px;
    }
  }
  /* Narrow windows move the views to the bottom edge, within reach of a thumb. */
  @media (max-width: 760px) {
    nav {
      position: fixed;
      z-index: 5;
      inset: auto 0 0;
      justify-content: space-around;
      height: calc(var(--tabs) + env(safe-area-inset-bottom, 0px));
      padding: 5px 8px env(safe-area-inset-bottom, 0px);
      border-top: 1px solid var(--line);
      background: var(--paper);
    }
    nav a {
      flex: 1;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
      height: 44px;
      padding: 0;
      font-size: 11px;
    }
    .bar {
      gap: 8px;
      padding-right: max(10px, calc(var(--captions) + 8px));
    }
    .search {
      flex: 1;
      margin-left: 0;
    }
  }
</style>
