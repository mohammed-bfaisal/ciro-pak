from orchestrator.services.coach import coach, rule_coach, valid

S = {"late": 2, "unsent": 1, "ai_accepted": 1, "ai_rejected": 3, "incidents": 6}


def test_rule_coach_returns_three_lines():
    for s in (S, {}, {"late": 1}):
        out = rule_coach(s)
        assert len(out["lines"]) == 3 and out["generated_by"] == "rules"


def test_llm_with_invented_number_is_rejected():
    n = []
    def llm(s):
        n.append(1)
        return {"lines": ["You missed 9 deadlines.", "Be faster.", "Read reasons."]}
    assert coach(S, llm)["generated_by"] == "rules" and len(n) == 2


def test_good_llm_output_is_used():
    llm = lambda s: {"lines": ["2 incidents were late.", "1 never got a unit.", "Read the reason line."], "generated_by": "free-model"}
    assert coach(S, llm)["generated_by"] == "free-model"


def test_wrong_line_count_is_invalid():
    assert not valid({"lines": ["a", "b"]}, S)


def test_llm_exception_falls_back():
    def llm(s): raise RuntimeError("x")
    assert coach(S, llm)["generated_by"] == "rules"
