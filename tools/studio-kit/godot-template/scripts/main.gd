extends Node3D
## The starter world: ground, light, an isometric camera that follows the hero, enemies in waves, loot and a HUD.
## Tap the ground to walk, tap an enemy to attack. Art, models, sounds and music come from the Studio project in
## res://assets/yanos/<project>/ (names: ground, hero, enemy, coin, music, sfx-slash, sfx-pickup… see YanAssets).

const PlayerScript := preload("res://scripts/player.gd")
const EnemyScript := preload("res://scripts/enemy.gd")
const CAMERA_OFFSET := Vector3(0, 13, 10)

var player: CharacterBody3D
var camera: Camera3D
var hp_bar: ProgressBar
var info: Label
var banner: Label
var gold := 0
var wave := 0


func _ready() -> void:
	randomize()
	_world()
	player = PlayerScript.new()
	player.name = "Player"
	add_child(player)
	player.health_changed.connect(_on_health)
	player.died.connect(_on_player_died)
	camera = Camera3D.new()
	camera.fov = 45.0
	add_child(camera)
	camera.position = player.position + CAMERA_OFFSET
	camera.look_at(player.position + Vector3.UP)
	_hud()
	_next_wave()
	YanAssets.play_music(["music", "theme", "dungeon"])


func _process(delta: float) -> void:
	if player and camera:
		camera.position = camera.position.lerp(player.position + CAMERA_OFFSET, 1.0 - exp(-delta * 6.0))
		camera.look_at(camera.position - CAMERA_OFFSET + Vector3.UP)


func _unhandled_input(event: InputEvent) -> void:
	if player.dead:
		if event is InputEventMouseButton and event.pressed:
			get_tree().reload_current_scene()
		return
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		_tap(event.position, false)
	elif event is InputEventMouseMotion and (event.button_mask & MOUSE_BUTTON_MASK_LEFT) != 0:
		_tap(event.position, true)                  # hold and drag to keep walking


func _tap(screen: Vector2, drag: bool) -> void:
	var from := camera.project_ray_origin(screen)
	var q := PhysicsRayQueryParameters3D.create(from, from + camera.project_ray_normal(screen) * 300.0)
	var hit := get_world_3d().direct_space_state.intersect_ray(q)
	if hit.is_empty():
		return
	var c: Object = hit.collider
	if not drag and c is Node and (c as Node).is_in_group("enemies"):
		player.attack_target(c)
	else:
		player.move_to(hit.position)


func _world() -> void:
	var we := WorldEnvironment.new()
	var e := Environment.new()
	e.background_mode = Environment.BG_COLOR
	e.background_color = Color(0.05, 0.05, 0.07)
	e.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	e.ambient_light_color = Color(0.6, 0.55, 0.7)
	e.ambient_light_energy = 0.55
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	e.glow_enabled = true
	e.fog_enabled = true
	e.fog_light_color = Color(0.08, 0.07, 0.1)
	e.fog_density = 0.012
	we.environment = e
	add_child(we)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-55, -35, 0)
	sun.light_energy = 1.1
	sun.shadow_enabled = true
	add_child(sun)

	var ground := StaticBody3D.new()
	var mesh := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(90, 90)
	mesh.mesh = plane
	var mat := StandardMaterial3D.new()
	var tex := YanAssets.texture(["ground", "floor", "texture", "tile"])
	if tex:
		mat.albedo_texture = tex
		mat.uv1_scale = Vector3(22, 22, 1)
	else:
		mat.albedo_color = Color(0.2, 0.19, 0.17)
	mesh.material_override = mat
	ground.add_child(mesh)
	var shape := CollisionShape3D.new()
	var box := BoxShape3D.new()
	box.size = Vector3(90, 0.2, 90)
	shape.shape = box
	shape.position.y = -0.1
	ground.add_child(shape)
	add_child(ground)

	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	var prop := YanAssets.model(["rock", "pillar", "tree", "prop"])
	for i in 28:
		var p := Vector3(rng.randf_range(-40, 40), 0, rng.randf_range(-40, 40))
		if p.length() < 7.0:
			continue
		_obstacle(p, rng, prop)


func _obstacle(p: Vector3, rng: RandomNumberGenerator, prop: Node3D) -> void:
	var body := StaticBody3D.new()
	var r := rng.randf_range(0.4, 0.9)
	var h := rng.randf_range(1.2, 3.6)
	if prop:
		var v := prop.duplicate() as Node3D
		v.rotation.y = rng.randf() * TAU
		body.add_child(v)
	else:
		var m := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = r * 0.8
		cyl.bottom_radius = r
		cyl.height = h
		m.mesh = cyl
		m.position.y = h / 2.0
		var rm := StandardMaterial3D.new()
		rm.albedo_color = Color(0.33, 0.31, 0.35)
		m.material_override = rm
		body.add_child(m)
	var cs := CollisionShape3D.new()
	var cshape := CylinderShape3D.new()
	cshape.radius = r
	cshape.height = h
	cs.shape = cshape
	cs.position.y = h / 2.0
	body.add_child(cs)
	body.position = p
	add_child(body)


func _hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hp_bar = ProgressBar.new()
	hp_bar.position = Vector2(24, 20)
	hp_bar.size = Vector2(260, 22)
	hp_bar.show_percentage = false
	var fill := StyleBoxFlat.new()
	fill.bg_color = Color(0.85, 0.15, 0.2)
	fill.set_corner_radius_all(6)
	hp_bar.add_theme_stylebox_override("fill", fill)
	layer.add_child(hp_bar)
	info = Label.new()
	info.position = Vector2(24, 48)
	info.add_theme_font_size_override("font_size", 22)
	layer.add_child(info)
	banner = Label.new()
	banner.set_anchors_preset(Control.PRESET_CENTER)
	banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	banner.add_theme_font_size_override("font_size", 40)
	layer.add_child(banner)
	_update_info()


func _update_info() -> void:
	if info:
		info.text = "Wave %d   Gold %d" % [wave, gold]


func _on_health(h: float, m: float) -> void:
	hp_bar.max_value = m
	hp_bar.value = h


func _next_wave() -> void:
	wave += 1
	for i in 2 + wave * 2:
		var e := EnemyScript.new()
		var a := randf() * TAU
		e.position = player.position + Vector3(cos(a), 0, sin(a)) * randf_range(12.0, 22.0)
		e.max_hp = 30.0 + wave * 12.0
		e.target = player
		e.died.connect(_on_enemy_died)
		add_child(e)
	_update_info()
	_show("Wave %d" % wave, 1.5)


func _on_enemy_died(e: Node3D) -> void:
	_drop_loot(e.global_position)
	var t := create_tween()
	t.tween_property(e, "scale", Vector3(1, 0.05, 1), 0.6).set_delay(0.4)
	t.tween_callback(e.queue_free)
	await get_tree().create_timer(1.2).timeout
	var alive := get_tree().get_nodes_in_group("enemies").filter(func(x): return not x.dead)
	if alive.is_empty() and not player.dead:
		_next_wave()


func _drop_loot(at: Vector3) -> void:
	var coin := Area3D.new()
	var m := YanAssets.model(["coin", "gold", "loot"])
	if m == null:
		var mi := MeshInstance3D.new()
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.25
		cyl.bottom_radius = 0.25
		cyl.height = 0.06
		mi.mesh = cyl
		mi.rotation_degrees.x = 90
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(1.0, 0.8, 0.2)
		mat.emission_enabled = true
		mat.emission = Color(1.0, 0.7, 0.1)
		mat.emission_energy_multiplier = 0.8
		mi.material_override = mat
		m = mi
	m.position.y = 0.5
	coin.add_child(m)
	var cs := CollisionShape3D.new()
	var sph := SphereShape3D.new()
	sph.radius = 0.8
	cs.shape = sph
	coin.add_child(cs)
	coin.position = at
	add_child(coin)
	var spin := coin.create_tween().set_loops()
	spin.tween_property(m, "rotation:y", TAU, 1.2).as_relative()
	coin.body_entered.connect(func(b):
		if b == player:
			gold += randi_range(3, 9)
			_update_info()
			YanAssets.play_sfx(["sfx-pickup", "pickup", "sfx-coin", "coin"])
			coin.queue_free())


func _on_player_died(_a: Node3D) -> void:
	_show("You fell. Tap to try again", 0.0)


func _show(text: String, seconds: float) -> void:
	banner.text = text
	banner.modulate.a = 1.0
	if seconds > 0.0:
		var t := create_tween()
		t.tween_property(banner, "modulate:a", 0.0, 0.6).set_delay(seconds)
