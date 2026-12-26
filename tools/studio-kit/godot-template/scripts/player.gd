extends "res://scripts/actor.gd"
## The hero: walks where you tap, attacks the enemy you tap, and hits back at enemies in reach on its own.

var target_pos := Vector3.ZERO
var target_enemy: Node3D = null


func _ready() -> void:
	add_to_group("player")
	speed = 6.0
	max_hp = 120.0
	damage = 22.0
	attack_range = 1.9
	attack_cooldown = 0.55
	setup(["hero", "player", "character"], Color(0.25, 0.5, 1.0))
	target_pos = global_position


func move_to(p: Vector3) -> void:
	target_enemy = null
	target_pos = p


func attack_target(e: Node3D) -> void:
	target_enemy = e


func _nearest_enemy(reach: float) -> Node3D:
	var best: Node3D = null
	var best_d := reach
	for e in get_tree().get_nodes_in_group("enemies"):
		if e.dead:
			continue
		var d := global_position.distance_to(e.global_position)
		if d < best_d:
			best_d = d
			best = e
	return best


func _physics_process(delta: float) -> void:
	if dead:
		return
	cooldown = maxf(0.0, cooldown - delta)
	if target_enemy != null and (not is_instance_valid(target_enemy) or target_enemy.dead):
		target_enemy = null
	var foe := target_enemy
	if foe == null and global_position.distance_to(target_pos) < 0.3:
		foe = _nearest_enemy(attack_range)          # standing still: defend yourself
	var goal := target_pos
	if foe:
		goal = foe.global_position
		if global_position.distance_to(goal) <= attack_range:
			goal = global_position
			target_pos = global_position
			face(foe.global_position)
			if cooldown == 0.0:
				cooldown = attack_cooldown
				play(["attack", "slash", "punch"], 0.05)
				YanAssets.play_sfx(["sfx-slash", "slash", "sfx-hit", "hit"], self)
				foe.take_hit(damage)
	if step_towards(goal, delta):
		play(["run", "walk"])
	elif cooldown < attack_cooldown - 0.35:
		play(["idle", "stand"])
