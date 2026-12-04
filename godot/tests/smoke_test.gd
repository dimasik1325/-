extends SceneTree

func _initialize():
    _run.call_deferred()

func _run():
    var game = load("res://scenes/main.tscn").instantiate()
    root.add_child(game)
    await process_frame
    game._start_game()
    await physics_frame
    if game.state != "playing" or game.enemies.size() != 5:
        push_error("Game failed to start with five enemies")
        quit(1)
        return
    if game.enemies[0].animation == null:
        push_error("Imported soldier animation player not found")
        quit(1)
        return
    game._shoot()
    if game.ammo != 29:
        push_error("Weapon failed to fire")
        quit(1)
        return
    game._reload()
    if game.reload_timer <= 0:
        push_error("Reload failed to start")
        quit(1)
        return
    game._pause_game()
    if game.state != "paused":
        push_error("Pause failed")
        quit(1)
        return
    game._continue_game()
    if game.state != "playing":
        push_error("Resume failed")
        quit(1)
        return
    game._finish(true)
    game._back_to_menu()
    if game.state != "menu":
        push_error("Returning to menu failed")
        quit(1)
        return
    print("Smoke test passed: scene, imported models, animation, combat, pause, menu")
    quit(0)
