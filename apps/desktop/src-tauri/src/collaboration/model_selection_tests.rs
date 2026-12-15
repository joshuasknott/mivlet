use super::*;

fn selected_profiles(selection: &str) -> Vec<MivletAgentProfile> {
    let mut agents = profiles();
    agents[0].model_id = selection.into();
    agents
}

fn start(ctx: &Context<'_>) -> Result<()> {
    group(ctx, "route-chat")?;
    work::start(
        ctx,
        "route-work".into(),
        "route-chat".into(),
        "lead".into(),
        "A harmless request".into(),
        false,
        None,
        None,
    )
}

fn queue(ctx: &Context<'_>, run: &str, room: &str, provider: &str, model: &str) -> Result<()> {
    let payload = json!({"id":run,"providerId":provider,"model":model,"status":"queued","transcript":"","threadId":room,"exchanges":[],"turn":1,"usage":{"inputTokens":0,"outputTokens":0,"costUsd":0.0},"pendingApprovalIds":[],"recoverable":true,"retryCount":0,"createdAt":TIME,"updatedAt":TIME});
    execution_attempt::upsert_scoped(
        ctx.conn,
        ctx.store,
        &ctx.scope.data,
        run,
        Some(room),
        provider,
        model,
        "queued",
        1,
        true,
        0,
        TIME,
        TIME,
        &payload,
    )
}

#[test]
fn automatic_selection_pins_the_scoped_route_without_changing_profile_freshness() {
    let store = store();
    fixture_with_profiles(&store, selected_profiles(""), |ctx| {
        start(ctx)?;
        bind(ctx, "route-work", "first")?;
        let item = work::current(ctx, "route-work", 1, Some("first"))?;
        assert!(item.model_option_id.is_empty());
        assert_eq!(
            item.resolved_model_option_id.as_deref(),
            Some("openai::fixture-model")
        );
        work::reconcile_profiles(ctx)?;
        assert_eq!(ctx.item("route-work")?.status, WorkStatus::Running);
        Ok(())
    });
    // A later transaction reads the durable pin and cannot switch providers.
    fixture_with_profiles(&store, selected_profiles(""), |ctx| {
        let mut item = ctx.item("route-work")?;
        item.status = WorkStatus::Queued;
        item.current_run_id = None;
        ctx.work(&item)?;
        queue(ctx, "different", "route-chat", "other", "fixture-model")?;
        assert!(work::bind(ctx, &item.id, 1, "different", None).is_err());
        bind(ctx, &item.id, "same-route")?;
        assert_eq!(ctx.item(&item.id)?.run_ids, ["first", "same-route"]);
        Ok(())
    });
}

#[test]
fn automatic_selection_still_rejects_wrong_conversation_generation_and_changed_profile() {
    let store = store();
    fixture_with_profiles(&store, selected_profiles(""), |ctx| {
        start(ctx)?;
        group(ctx, "other-chat")?;
        queue(ctx, "foreign", "other-chat", "openai", "fixture-model")?;
        assert!(work::bind(ctx, "route-work", 1, "foreign", None).is_err());
        queue(ctx, "stale", "route-chat", "openai", "fixture-model")?;
        assert!(work::bind(ctx, "route-work", 2, "stale", None).is_err());
        assert!(ctx.item("route-work")?.resolved_model_option_id.is_none());
        Ok(())
    });
    fixture(&store, |ctx| {
        assert!(work::bind(ctx, "route-work", 1, "stale", None).is_err());
        assert!(ctx.item("route-work")?.run_ids.is_empty());
        Ok(())
    });
}

#[test]
fn explicit_selection_rejects_a_different_provider_or_model() {
    fixture(&store(), |ctx| {
        start(ctx)?;
        for (run, provider, model) in [
            ("wrong-provider", "other", "fixture-model"),
            ("wrong-model", "openai", "other-model"),
        ] {
            queue(ctx, run, "route-chat", provider, model)?;
            assert!(work::bind(ctx, "route-work", 1, run, None).is_err());
        }
        bind(ctx, "route-work", "correct")?;
        assert_eq!(ctx.item("route-work")?.run_ids, ["correct"]);
        Ok(())
    });
}

#[test]
fn legacy_model_selection_is_pinned_to_its_first_provider() {
    fixture_with_profiles(&store(), selected_profiles("fixture-model"), |ctx| {
        start(ctx)?;
        bind(ctx, "route-work", "first")?;
        let mut item = ctx.item("route-work")?;
        item.status = WorkStatus::Queued;
        item.current_run_id = None;
        ctx.work(&item)?;
        queue(ctx, "different", "route-chat", "other", "fixture-model")?;
        assert!(work::bind(ctx, &item.id, 1, "different", None).is_err());
        Ok(())
    });
}

#[test]
fn reconciled_continue_resolves_again_only_in_the_new_generation() {
    fixture_with_profiles(&store(), selected_profiles(""), |ctx| {
        start(ctx)?;
        bind(ctx, "route-work", "first")?;
        let mut item = ctx.item("route-work")?;
        item.status = WorkStatus::AwaitingUser;
        ctx.work(&item)?;
        commands::apply(
            ctx,
            Command::ContinueWork {
                id: item.id.clone(),
                expected_generation: 1,
                reconcile: true,
            },
        )?;
        assert!(ctx.item(&item.id)?.resolved_model_option_id.is_none());
        queue(ctx, "new-route", "route-chat", "other", "other-model")?;
        assert!(work::bind(ctx, &item.id, 1, "new-route", None).is_err());
        work::bind(ctx, &item.id, 2, "new-route", None)?;
        assert_eq!(
            ctx.item(&item.id)?.resolved_model_option_id.as_deref(),
            Some("other::other-model")
        );
        Ok(())
    });
}

#[test]
fn existing_work_without_a_resolved_route_remains_readable() {
    fixture(&store(), |ctx| {
        start(ctx)?;
        let mut value = serde_json::to_value(ctx.item("route-work")?).unwrap();
        value
            .as_object_mut()
            .unwrap()
            .remove("resolvedModelOptionId");
        let item: Work = serde_json::from_value(value).unwrap();
        assert!(item.resolved_model_option_id.is_none());
        Ok(())
    });
}
