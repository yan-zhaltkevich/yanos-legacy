extends "res://scripts/actor.gd"
## An enemy: wanders until the hero comes near, then chases and attacks.

var target: Node3D
var aggro := 13.0
var _wander := Vector3.ZERO
var _wander_t := 0.0


func _ready() -> void:
	add_to_group("enemies")
	speed = 3.6
	damage = 8.0
	attack_range = 1.5
	attack_cooldown = 1.1
	setup(["enemy", "monster", "skeleton", "goblin"], Color(0.85, 0.2, 0.2), 0.42, 1.7)
	_wander = global_position


func _physics_process(delta: float) -> void:
	if dead:
		return
	cooldown = maxf(0.0, cooldown - delta)
	var goal := _wander
	if is_instance_valid(target) and not target.dead and global_position.distance_to(target.global_position) < aggro:
		goal = target.global_position
		if global_position.distance_to(goal) <= attack_range:
			goal = global_position
			face(target.global_position)
			if cooldown == 0.0:
				cooldown = attack_cooldown
				play(["attack", "punch", "bite"], 0.05)
				target.take_hit(damage)
	else:
		_wander_t -= delta
		if _wander_t <= 0.0:
			_wander_t = randf_range(2.0, 4.0)
			_wander = global_position + Vector3(randf_range(-4, 4), 0, randf_range(-4, 4))
	if step_towards(goal, delta):
		play(["run", "walk"])
	elif cooldown < attack_cooldown - 0.4:
		play(["idle"])
