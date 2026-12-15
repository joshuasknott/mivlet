use super::*;

#[test]
fn agent_welcome_opens_main_chat_once_with_own_context_and_no_user_message() {
    let store = store();
    let key = fixture(&store, |ctx| {
        let command: Command =
            serde_json::from_value(json!({ "action": "welcome-agent", "agentId": "lead" }))
                .unwrap();
        commands::apply(ctx, command)?;
        let room = chats::open_main(ctx, "lead")?;
        let all = ctx.all_work()?;
        assert_eq!(all.len(), 1);
        let welcome = &all[0];
        assert_eq!(welcome.conversation_id, room.id);
        assert_eq!(welcome.origin.as_deref(), Some("agent-welcome"));
        assert_eq!(welcome.permission_mode, "read-only");
        assert_eq!(welcome.max_turns, 1);
        assert!(welcome.user_request.is_empty());
        assert!(welcome.attachments.is_empty());
        assert!(message::list(ctx.conn, ctx.store, &ctx.scope.data, &room.id)?.is_empty());
        let context: serde_json::Value =
            serde_json::from_str(&welcome.captured_context.as_ref().unwrap().text).unwrap();
        assert_eq!(context["agentInstructions"], "Fixture teammate");
        assert!(!background::eligible(
            welcome,
            profile(ctx.profiles, "lead")?
        ));
        Ok(welcome.id.clone())
    });
    fixture(&store, |ctx| {
        commands::apply(
            ctx,
            Command::WelcomeAgent {
                agent_id: "lead".into(),
            },
        )?;
        assert_eq!(ctx.all_work()?.len(), 1);
        assert_eq!(ctx.item(&key)?.generation, 1);
        bind(ctx, &key, "welcome-run")?;
        complete(ctx, &key, "welcome-run", "What would you like help with?")?;
        commands::apply(
            ctx,
            Command::WelcomeAgent {
                agent_id: "lead".into(),
            },
        )?;
        let saved = ctx.item(&key)?;
        assert_eq!(saved.status, WorkStatus::Completed);
        assert_eq!(ctx.all_work()?.len(), 1);
        let messages = message::list(ctx.conn, ctx.store, &ctx.scope.data, &saved.conversation_id)?;
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].kind, "assistant");
        Ok(())
    });
}

#[test]
fn agent_welcome_never_prepends_a_greeting_to_existing_history_or_work() {
    fixture(&store(), |ctx| {
        let lead = chats::open_main(ctx, "lead")?;
        output(ctx, &lead.id, "existing-answer", "An existing answer")?;
        work::welcome(ctx, "lead")?;
        assert!(ctx.all_work()?.is_empty());
        let reviewer = chats::open_main(ctx, "reviewer")?;
        work::start(
            ctx,
            "existing-work".into(),
            reviewer.id,
            "reviewer".into(),
            "Review this".into(),
            false,
            None,
            None,
        )?;
        work::welcome(ctx, "reviewer")?;
        assert_eq!(ctx.all_work()?.len(), 1);
        assert!(work::welcome(ctx, "missing-agent").is_err());
        Ok(())
    });
}

#[test]
fn agent_welcome_restart_requires_explicit_continuation_without_replay() {
    let store = store();
    let key = fixture(&store, |ctx| {
        work::welcome(ctx, "lead")?;
        Ok(ctx.all_work()?[0].id.clone())
    });
    recover(&store).unwrap();
    fixture(&store, |ctx| {
        work::welcome(ctx, "lead")?;
        let saved = ctx.item(&key)?;
        assert_eq!(saved.status, WorkStatus::AwaitingUser);
        assert!(saved.run_ids.is_empty());
        assert_eq!(ctx.all_work()?.len(), 1);
        Ok(())
    });
}
