extends CharacterBody3D
## What the hero and the enemies share: a body, health, a model (or a capsule), animations with blending,
## facing, moving towards a point and a hit flash.

signal health_changed(hp: float, max_hp: float)
signal died(actor: Node3D)

@export var speed := 5.0
@export var max_hp := 100.0
@export var damage := 10.0
@export var attack_range := 1.6
@export var attack_cooldown := 0.8

var hp := 100.0
var cooldown := 0.0
var dead := false
var visual: Node3D
var anim: AnimationPlayer
var _body_mat: StandardMaterial3D
var _current := ""


func setup(model_names: Array, color: Color, radius := 0.4, height := 1.8) -> void:
	hp = max_hp
	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = radius
	cap.height = height
	col.shape = cap
	col.position.y = height / 2.0
	add_child(col)
	visual = YanAssets.model(model_names)
	if visual == null:
		visual = Node3D.new()
		var m := MeshInstance3D.new()
		var cm := CapsuleMesh.new()
		cm.radius = radius
		cm.height = height
		m.mesh = cm
		m.position.y = height / 2.0
		_body_mat = StandardMaterial3D.new()
		_body_mat.albedo_color = color
		m.material_override = _body_mat
		visual.add_child(m)
		var nose := MeshInstance3D.new()           # shows where the capsule looks
		var bm := BoxMesh.new()
		bm.size = Vector3(0.18, 0.18, 0.3)
		nose.mesh = bm
		nose.position = Vector3(0, height * 0.75, radius)
		visual.add_child(nose)
	add_child(visual)
	anim = YanAssets.find_animation_player(visual)
	health_changed.emit.call_deferred(hp, max_hp)


func play(names: Array, blend := 0.15) -> void:
	var a := YanAssets.pick_animation(anim, names)
	if a != "" and a != _current:
		_current = a
		anim.play(a, blend)


func face(point: Vector3) -> void:
	var look := Vector3(point.x, global_position.y, point.z)
	if look.distance_to(global_position) > 0.05:
		visual.look_at(look, Vector3.UP, true)     # models look along +Z


func step_towards(goal: Vector3, delta: float) -> bool:
	var to := goal - global_position
	to.y = 0.0
	var moving := to.length() > 0.15
	if moving:
		var dir := to.normalized()
		velocity.x = dir.x * speed
		velocity.z = dir.z * speed
		face(global_position + dir)
	else:
		velocity.x = 0.0
		velocity.z = 0.0
	velocity.y = 0.0 if is_on_floor() else velocity.y - 20.0 * delta
	move_and_slide()
	return moving


func take_hit(amount: float) -> void:
	if dead:
		return
	hp = maxf(0.0, hp - amount)
	health_changed.emit(hp, max_hp)
	_flash()
	if hp <= 0.0:
		dead = true
		play(["death", "die", "dying"], 0.1)
		died.emit(self)
	else:
		play(["hit", "impact", "damage"], 0.05)


func _flash() -> void:
	if _body_mat == null:
		return
	_body_mat.emission_enabled = true
	_body_mat.emission = Color(1, 1, 1)
	var t := create_tween()
	t.tween_property(_body_mat, "emission_energy_multiplier", 0.0, 0.25).from(2.0)
