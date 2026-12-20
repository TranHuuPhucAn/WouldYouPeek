# Local CI load trial, 20 December 2026

On this machine, two simultaneous full suites passed. All four failed when launched together. Four slots allow overlap, but synchronized test work was unreliable. See [how to repeat the trial](README.md#reproduce-the-concurrent-ci-trial).

Docker reported 11 CPUs and 7.65 GiB. The per-user limit file was absent and the registry started empty. Checkout A was `~/Documents/ChatGPT/PERSONALITY Project/would-you-peek` on UI/rework. B was a detached worktree at `/private/tmp/wyp-load-2b310c8`. The baseline ran at `2b310c8`. The remaining trials used `a496b4f`, which changed only README instructions. All databases were disposable.

## Ordinary suites

Each batch launched independent `npm run test:ci` commands together. Elapsed time runs through the last exit, rounded to seconds. CPU and memory are means of eight sums across the batch's Supabase containers. Samples started 130 seconds after launch and repeated every 30 seconds through 340 seconds using `docker stats --no-stream`. One busy core is 100%. Container counts dipped during database resets. These snapshots exclude host processes and do not measure peak use. Each batch ran once and reached different stages at the same offsets.

| Concurrent suites | CPU | Memory (MiB) | Elapsed | Passed |
| --- | ---: | ---: | ---: | ---: |
| 1 | 28.1% | 797 | 359 s | 1/1 |
| 2 | 42.2% | 1,357 | 418 s | 2/2 |
| 4 | 67.1% | 2,550 | 424 s | 0/4 |

| Batch | Checkout | Run ID | Exit and observation |
| --- | --- | --- | --- |
| 1 | A | `24b03689-0afc-4cfb-934c-4d086c35bc04` | 0 |
| 2 | A | `46f31090-12e2-4bca-98c5-5f10e928aa05` | 0 |
| 2 | B | `c61ee629-7025-4f64-b1d3-46344eebb307` | 0 |
| 4 | A | `ea18ae97-49d6-4ab8-a854-f4e6a9d8757a` | 1 after 416 s, seven failures including a tutorial lookup for “2 of 14” |
| 4 | B | `065cc289-b4d9-4f44-b3e3-a063cfc14643` | 1 after 406 s, one private draft failure |
| 4 | A | `5706ea54-d100-45f8-a93a-cd192ceb3544` | 1 after 424 s, two failures including switching a recording to YouTube |
| 4 | B | `e4978de8-2caa-4a1c-a133-4128b996c817` | 1 after 413 s, five failures including tutorial and draft flows |

All four failures included frontend tests exceeding five seconds. They stopped before later verification stages, so their elapsed time cannot establish full-suite throughput. Status showed four active IDs eight seconds after launch and 28 containers were sampled together. After each batch the registry and workspace checks were clear and Docker listed no matching containers, volumes or networks.

## Two live reviews and three ordinary invocations

Both interactive terminals started together in A. Each ran `npm run test:ci -- --review` with its own local ticket under `.scratch/parallel-local-ci/issues/`. Browser actions used the printed ID with `node scripts/playwright-ticket.mjs`.

| Checkout | Ticket or role | Run ID | Result |
| --- | --- | --- | --- |
| A | 07 Home | `ade1f4e2-392b-4cec-b13d-9947f37e52d2` | Exit 0 |
| A | 03 Library | `438edfbb-1200-4717-9ca9-420df533117c` | Exit 0 |
| B | First ordinary | `05ce2423-b59c-4772-8240-e2ad37cd62ca` | Exit 0, 407 s |
| A | Second ordinary | `96a83b80-ad87-48f5-acd4-17f22ac3bf2c` | Exit 0, 425 s |
| B | Fifth invocation | `75feaa33-2a18-4e6d-b5a8-f0d87f2fa6da` | Exit 0, 709 s including queue |

1. Home `goto /` and Library `goto /library` followed by snapshots showed Featured Moment and Search players respectively. Home `tab-new /library` and Library `tab-new /` each showed “Outside this ticket's allowed pages.” Both returned with `tab-select 0`.
2. With both browsers ready, ordinary starts were staggered by 63 seconds. Status showed four active before the fifth launch. At elapsed times 565, 565, 83 and 21 seconds, the fifth was waiting at position one for 17 seconds. Each active project had seven Supabase containers, two volumes and one network. The waiter had none.
3. Library `fill e27 "trial one"` changed the search value. Home snapshots before and after were identical. Home `reload` showed Featured Moment with fresh references and the Library snapshot still read “trial one”.
4. Status sampled about every four seconds through admission never exceeded four active runs. The first ordinary suite reported cleanup and its resources disappeared. The fifth became active without input while both reviews and the second suite remained active.
5. After that exit, Home `reload` showed Featured Moment and Library `fill e27 "trial two"` showed the new value. After both ordinary passes, Home's scoped `done` completed teardown. Library still showed “trial two” before its own `done`. Both reported cleanup. Only the fifth project remained.
6. The fifth suite passed. Status and both workspace parents were empty. Docker listed no matching containers, volumes or networks.
