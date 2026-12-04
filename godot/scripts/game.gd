extends Node3D

const MAP = preload("res://scenes/dust_outpost.tscn")
const SOLDIER = preload("res://assets/soldier.glb")
const RIFLE = preload("res://assets/rifle.glb")
const BACKGROUND = preload("res://assets/menu-bg.png")
const SPAWNS = [Vector3(-5,0,-18), Vector3(5,0,-18), Vector3(-9,0,-7), Vector3(9,0,-7), Vector3(0,0,-3)]
var player: CharacterBody3D
var camera: Camera3D
var gun: Node3D
var enemies = []
var state = "menu"
var health = 100.0
var ammo = 30
var reserve = 90
var kills = 0
var time_left = 180.0
var shot_timer = 0.0
var reload_timer = 0.0
var message_timer = 0.0
var mouse_pitch = 0.0
var hud: Control
var menu: Control
var hud_label: Label
var ammo_label: Label
var time_label: Label
var enemy_label: Label
var message_label: Label
var center_cross: Label
var pause_panel: PanelContainer
var pause_title: Label
var pause_text: Label
var continue_button: Button

func _ready():
    add_child(MAP.instantiate())
    _create_player()
    _create_ui()
    Input.mouse_mode = Input.MOUSE_MODE_VISIBLE

func _create_player():
    player = CharacterBody3D.new()
    player.name = "Player"
    add_child(player)
    player.position = Vector3(0, 0.05, 20)
    var collision = CollisionShape3D.new()
    var capsule = CapsuleShape3D.new()
    capsule.radius = 0.36
    capsule.height = 1.75
    collision.shape = capsule
    collision.position.y = 0.875
    player.add_child(collision)
    camera = Camera3D.new()
    camera.position.y = 1.55
    camera.fov = 75
    camera.current = true
    player.add_child(camera)
    gun = Node3D.new()
    gun.position = Vector3(0.32, -0.3, -0.42)
    camera.add_child(gun)
    var rifle = RIFLE.instantiate()
    rifle.scale = Vector3(0.31, 0.31, 0.31)
    rifle.rotation.y = PI / 2.0
    gun.add_child(rifle)

func _label(text: String, size: int, color = Color.WHITE) -> Label:
    var l = Label.new()
    l.text = text
    l.add_theme_font_size_override("font_size", size)
    l.add_theme_color_override("font_color", color)
    l.add_theme_color_override("font_shadow_color", Color(0,0,0,0.8))
    l.add_theme_constant_override("shadow_offset_x", 2)
    l.add_theme_constant_override("shadow_offset_y", 2)
    return l

func _button(text: String, pos: Vector2, size: Vector2, callback: Callable) -> Button:
    var b = Button.new()
    b.text = text
    b.position = pos
    b.size = size
    b.add_theme_font_size_override("font_size", 20)
    b.pressed.connect(callback)
    return b

func _create_ui():
    var layer = CanvasLayer.new()
    add_child(layer)
    hud = Control.new()
    hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
    layer.add_child(hud)
    hud_label = _label("100 HP", 32)
    hud_label.position = Vector2(35, 650)
    hud.add_child(hud_label)
    ammo_label = _label("30 / 90", 32)
    ammo_label.position = Vector2(1080, 650)
    hud.add_child(ammo_label)
    time_label = _label("03:00", 30)
    time_label.position = Vector2(590, 20)
    hud.add_child(time_label)
    enemy_label = _label("ПРОТИВНИКИ: 5", 20)
    enemy_label.position = Vector2(1010, 25)
    hud.add_child(enemy_label)
    center_cross = _label("+", 28, Color(0.8,1,0.65))
    center_cross.position = Vector2(631, 342)
    hud.add_child(center_cross)
    message_label = _label("", 24, Color(1, 0.79, 0.45))
    message_label.position = Vector2(430, 90)
    message_label.size = Vector2(420, 40)
    message_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    hud.add_child(message_label)
    hud.hide()

    menu = Control.new()
    menu.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    layer.add_child(menu)
    var bg = TextureRect.new()
    bg.texture = BACKGROUND
    bg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
    bg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
    bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    menu.add_child(bg)
    var tint = ColorRect.new()
    tint.color = Color(0.04,0.07,0.06,0.78)
    tint.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    menu.add_child(tint)
    var brand = _label("D ✦   DESERT STRIKE     /     ТАКТИЧЕСКИЙ ШУТЕР", 20, Color(0.91,0.72,0.45))
    brand.position = Vector2(70, 42)
    menu.add_child(brand)
    var title = _label("DESERT\nSTRIKE", 96)
    title.position = Vector2(90, 140)
    menu.add_child(title)
    var desc = _label("Операция: DUST OUTPOST\nУстрани пять противников на загруженной 3D-карте.", 21)
    desc.position = Vector2(95, 405)
    menu.add_child(desc)
    menu.add_child(_button("НАЧАТЬ ИГРУ   →", Vector2(95, 495), Vector2(255, 58), _start_game))
    var help = _label("WASD — движение   •   Мышь — обзор   •   ЛКМ — огонь\nR — перезарядка   •   Shift — бег   •   Esc — пауза", 17, Color(0.85,0.87,0.82))
    help.position = Vector2(95, 580)
    menu.add_child(help)
    var mark = _label("01 / 01\nDUST OUTPOST\n\nОПЕРАЦИЯ: УСТРАНЕНИЕ\nПРОТИВНИКИ: 5 БОТОВ", 20)
    mark.position = Vector2(890, 420)
    menu.add_child(mark)
    menu.add_child(_button("ВЫХОД", Vector2(1065, 655), Vector2(140, 44), get_tree().quit))

    pause_panel = PanelContainer.new()
    pause_panel.position = Vector2(390, 200)
    pause_panel.size = Vector2(500, 320)
    layer.add_child(pause_panel)
    var stack = VBoxContainer.new()
    stack.add_theme_constant_override("separation", 20)
    pause_panel.add_child(stack)
    pause_title = _label("ПАУЗА", 48)
    pause_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    stack.add_child(pause_title)
    pause_text = _label("", 20)
    pause_text.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    stack.add_child(pause_text)
    continue_button = Button.new()
    continue_button.text = "ПРОДОЛЖИТЬ"
    continue_button.custom_minimum_size = Vector2(0, 48)
    continue_button.pressed.connect(_continue_game)
    stack.add_child(continue_button)
    var back = Button.new()
    back.text = "В ГЛАВНОЕ МЕНЮ"
    back.custom_minimum_size = Vector2(0, 48)
    back.pressed.connect(_back_to_menu)
    stack.add_child(back)
    pause_panel.hide()

func _start_game():
    for enemy in enemies:
        if is_instance_valid(enemy.body):
            enemy.body.queue_free()
    enemies.clear()
    health = 100.0
    ammo = 30
    reserve = 90
    kills = 0
    time_left = 180.0
    shot_timer = 0.0
    reload_timer = 0.0
    player.position = Vector3(0,0.05,20)
    player.rotation = Vector3.ZERO
    camera.rotation = Vector3.ZERO
    mouse_pitch = 0.0
    for point in SPAWNS:
        _spawn_enemy(point)
    state = "playing"
    menu.hide()
    pause_panel.hide()
    hud.show()
    Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
    _message("УСТРАНИ ВСЕХ ПРОТИВНИКОВ")
    _update_hud()

func _spawn_enemy(point: Vector3):
    var body = CharacterBody3D.new()
    body.position = point
    body.set_meta("enemy", true)
    add_child(body)
    var shape = CollisionShape3D.new()
    var capsule = CapsuleShape3D.new()
    capsule.radius = 0.42
    capsule.height = 1.8
    shape.shape = capsule
    shape.position.y = 0.9
    body.add_child(shape)
    var model = SOLDIER.instantiate()
    model.scale = Vector3(0.8,0.8,0.8)
    body.add_child(model)
    var anim = model.find_child("AnimationPlayer", true, false)
    if anim:
        for animation in anim.get_animation_list():
            if str(animation).ends_with("Idle"):
                anim.play(animation)
                break
    enemies.append({"body": body, "hp": 100, "cooldown": randf_range(1.0, 3.0), "animation": anim})

func _unhandled_input(event):
    if event is InputEventKey and event.pressed and not event.echo:
        if event.keycode == KEY_ESCAPE:
            if state == "playing":
                _pause_game()
            elif state == "paused":
                _continue_game()
        if event.keycode == KEY_R and state == "playing":
            _reload()
        if event.keycode == KEY_F11:
            if DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN:
                DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
            else:
                DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_FULLSCREEN)
    if event is InputEventMouseMotion and state == "playing":
        player.rotate_y(-event.relative.x * 0.0025)
        mouse_pitch = clamp(mouse_pitch - event.relative.y * 0.0025, -1.25, 1.25)
        camera.rotation.x = mouse_pitch

func _physics_process(delta):
    if state != "playing":
        return
    time_left -= delta
    if time_left <= 0:
        _finish(false)
        return
    var input = Vector2.ZERO
    if Input.is_key_pressed(KEY_W): input.y -= 1
    if Input.is_key_pressed(KEY_S): input.y += 1
    if Input.is_key_pressed(KEY_A): input.x -= 1
    if Input.is_key_pressed(KEY_D): input.x += 1
    input = input.normalized()
    var direction = player.global_transform.basis * Vector3(input.x, 0, input.y)
    var speed = 7.0 if Input.is_key_pressed(KEY_SHIFT) else 4.3
    player.velocity.x = direction.x * speed
    player.velocity.z = direction.z * speed
    player.velocity.y -= 20.0 * delta
    player.move_and_slide()
    shot_timer = max(0.0, shot_timer - delta)
    if reload_timer > 0:
        reload_timer -= delta
        if reload_timer <= 0:
            var amount = min(30-ammo, reserve)
            ammo += amount
            reserve -= amount
    if Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
        _shoot()
    gun.position.z = lerp(gun.position.z, -0.42, min(1.0, delta * 15.0))
    if message_timer > 0:
        message_timer -= delta
        if message_timer <= 0: message_label.text = ""
    _update_enemies(delta)
    _update_hud()

func _shoot():
    if shot_timer > 0 or reload_timer > 0: return
    if ammo <= 0:
        _reload()
        return
    shot_timer = 0.13
    ammo -= 1
    gun.position.z = -0.32
    var origin = camera.global_position
    var end = origin - camera.global_transform.basis.z * 100.0
    var query = PhysicsRayQueryParameters3D.create(origin, end)
    query.exclude = [player.get_rid()]
    var hit = get_world_3d().direct_space_state.intersect_ray(query)
    if hit and hit.collider.has_meta("enemy"):
        for enemy in enemies:
            if enemy.body == hit.collider:
                enemy.hp -= 34
                if enemy.hp <= 0:
                    enemy.body.queue_free()
                    enemies.erase(enemy)
                    kills += 1
                    _message("ПРОТИВНИК УСТРАНЁН")
                    if kills >= 5: _finish(true)
                break

func _reload():
    if reload_timer <= 0 and ammo < 30 and reserve > 0:
        reload_timer = 1.3
        _message("ПЕРЕЗАРЯДКА")

func _update_enemies(delta):
    for enemy in enemies:
        var body = enemy.body
        if not is_instance_valid(body): continue
        var direction = player.global_position - body.global_position
        var distance = direction.length()
        if distance > 0.1:
            body.look_at(Vector3(player.global_position.x,body.global_position.y,player.global_position.z), Vector3.UP)
        body.velocity.y -= 20.0 * delta
        body.velocity.x = 0
        body.velocity.z = 0
        body.move_and_slide()
        enemy.cooldown -= delta
        if distance < 27 and enemy.cooldown <= 0:
            enemy.cooldown = randf_range(1.4, 2.7)
            var origin = body.global_position + Vector3(0,1.3,0)
            var target = player.global_position + Vector3(0,1.3,0)
            var query = PhysicsRayQueryParameters3D.create(origin, target)
            query.exclude = [body.get_rid()]
            var hit = get_world_3d().direct_space_state.intersect_ray(query)
            if hit and hit.collider == player and randf() < 0.65:
                health -= randf_range(8, 13)
                _message("ТЫ ПОД ОГНЁМ!")
                if health <= 0:
                    health = 0
                    _finish(false)
                    return

func _update_hud():
    hud_label.text = "%d HP" % int(ceil(health))
    ammo_label.text = "%02d / %02d" % [ammo, reserve]
    enemy_label.text = "ПРОТИВНИКИ: %d" % (5-kills)
    var t = int(max(0.0, time_left))
    time_label.text = "%02d:%02d" % [int(t / 60), t % 60]

func _message(text: String):
    message_label.text = text
    message_timer = 2.0

func _pause_game():
    state = "paused"
    Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    pause_title.text = "ПАУЗА"
    pause_text.text = "Бой приостановлен"
    continue_button.text = "ПРОДОЛЖИТЬ"
    pause_panel.show()

func _continue_game():
    if state == "ended":
        _start_game()
    elif state == "paused":
        state = "playing"
        pause_panel.hide()
        Input.mouse_mode = Input.MOUSE_MODE_CAPTURED

func _finish(won: bool):
    state = "ended"
    Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    pause_title.text = "ПОБЕДА" if won else "ПОРАЖЕНИЕ"
    pause_text.text = "Устранено противников: %d из 5" % kills
    continue_button.text = "ИГРАТЬ СНОВА"
    pause_panel.show()

func _back_to_menu():
    state = "menu"
    Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
    pause_panel.hide()
    hud.hide()
    menu.show()
