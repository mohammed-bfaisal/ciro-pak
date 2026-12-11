# Free tier limits

Checked on 11 December 2026 from each provider's own documentation. These numbers change, so treat the dates as part of the fact and recheck before the demo.

## Groq (speech to text)

Whisper large v3 and Whisper large v3 turbo share the same free limits.

| Limit | Value |
|---|---|
| Requests per minute | 20 |
| Requests per day | 2,000 |
| Audio seconds per hour | 7,200 |
| Audio seconds per day | 28,800 |

Some third party pages list higher figures (for example 14,400 requests per day). Those are for other Groq models and should not be used for planning. Source is console.groq.com/docs/rate-limits.

What it means for us. A 90 second emergency call costs 90 audio seconds, so the hourly cap allows about 80 calls per hour and the daily cap about 320 calls per day. That is far more than a demo needs.

## OpenRouter (verification review and brief)

| Account | Free model requests per minute | Free model requests per day |
|---|---|---|
| Under 10 credits ever purchased | 20 | 50 |
| 10 credits or more ever purchased | 20 | 1,000 |

Only model ids ending in the free suffix count as free. Failed attempts count toward the daily limit, and a negative balance blocks free models. Source is openrouter.ai/docs/api-reference/limits.

What it means for us. With 50 requests per day the optional LLM audit of a call must stay optional. The heuristic verdict is the base and the LLM note is only added when the request succeeds (tested in `test_provider_fallback.py`). Training shifts must not call the LLM per event.

## Twilio trial

| Item | Limit |
|---|---|
| Trial length | 30 days |
| Recipients | Only verified numbers, up to 5 per account |
| Sign up number | Verified automatically |
| Phone numbers | One trial number |
| Messages | Start with a trial notice, templates only |
| Calls | Non Twilio numbers must be verified first or the call fails |

Source is twilio.com/docs/usage/trials.

What it means for us. The demo can take a live phone call only from numbers we verify ahead of time. Pakistani numbers must be added as verified caller ids before the demo day. Check that the trial has not expired before the event, because the trial is only 30 days.

## How the code behaves when a limit is hit

| Case | Behaviour | Test |
|---|---|---|
| Groq returns 429 or a server error in auto mode | Try OpenAI if a key exists, then local Whisper | `test_auto_mode_falls_back_from_groq_429_to_openai` |
| Every cloud provider fails in auto mode | Local Whisper | `test_auto_mode_falls_back_to_local_when_all_cloud_fail` |
| Provider is set explicitly and returns 429 | The error is raised and not hidden | `test_explicit_groq_mode_does_not_hide_a_429` |
| Bad key or bad request (401, 400) | Raised, never retried | `test_bad_request_is_not_retried_in_auto_mode` |
| OpenRouter returns 429 | The note is skipped and the heuristic verdict stands | `test_openrouter_429_leaves_the_heuristic_verdict_intact` |
