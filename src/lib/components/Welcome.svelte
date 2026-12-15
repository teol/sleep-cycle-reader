<script lang="ts">
  import { FileUp, LoaderCircle } from 'lucide-svelte';

  let { importing, onimport }: { importing: boolean; onimport: () => void } = $props();
</script>

<section class="welcome" aria-labelledby="welcome-title">
  <div>
    <h1 id="welcome-title" class="display">Drop your Sleep Cycle export here.</h1>
    <p>
      Every night you recorded becomes one bar on the clock, from the hour you went to bed to the
      hour you woke up.
    </p>
    <button class="btn-fill" onclick={onimport} disabled={importing}>
      {#if importing}<LoaderCircle size={16} class="spin" />Importing your nights…{:else}<FileUp
          size={16}
        />Choose a CSV file{/if}
    </button>
  </div>
  <ol>
    <li>In the Sleep Cycle app, export your complete sleep data.</li>
    <li>Send the CSV file to this computer and drop it in this window.</li>
    <li>Import again whenever you like. Nights you already have are skipped.</li>
  </ol>
  <p class="private">
    Your nights stay on this computer. There is no account, no tracking and no cloud.
  </p>
</section>

<style>
  .welcome {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 40px;
    min-height: 100%;
    padding: 9vh max(var(--gutter), 7vw) 36px;
    background: linear-gradient(
      var(--sky-dusk),
      var(--sky-evening) 22%,
      var(--sky-midnight) 48%,
      var(--sky-dawn) 72%,
      var(--sky-morning) 90%,
      var(--sky-noon)
    );
  }
  h1 {
    max-width: 12em;
    font-size: clamp(32px, 5.4vw, 68px);
  }
  p {
    max-width: 34em;
    margin: 20px 0 26px;
    color: var(--ink-2);
    font-size: 16px;
    line-height: 1.5;
  }
  button {
    min-height: 42px;
    padding: 0 20px;
    border-radius: 9px;
    font-size: 15px;
  }
  ol {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 18px 36px;
    max-width: 900px;
    padding: 0;
    counter-reset: step;
    color: var(--ink);
    font-size: 14px;
  }
  li {
    counter-increment: step;
  }
  li::before {
    content: counter(step);
    display: block;
    font-family: var(--display);
    font-stretch: 120%;
    font-size: 24px;
  }
  .private {
    max-width: none;
    margin: 0;
    font-size: 13px;
  }
</style>
