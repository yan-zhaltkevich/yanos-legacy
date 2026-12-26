extends Node
## Files of the YanOS Studio project, synced by the agent into res://assets/yanos/<project>/ (studio_download).
## Ask by name without extension; several names are tried in order, and "hero" also finds "hero_front".
## A missing file gives null: the game falls back to simple shapes, so it runs before any art exists.

const ROOT := "res://assets/yanos"
const IMAGE := ["png", "jpg", "jpeg", "webp"]
const MODEL := ["glb", "gltf"]
const AUDIO := ["wav", "ogg", "mp3"]

var files := {}            # lowercase base name -> Array of res:// paths
var _music: AudioStreamPlayer


func _ready() -> void:
	_scan(ROOT)
	_music = AudioStreamPlayer.new()
	_music.volume_db = -10.0
	add_child(_music)
	_music.finished.connect(_music.play)        # loop


func _scan(dir_path: String) -> void:
	var d := DirAccess.open(dir_path)
	if d == null:
		return
	d.list_dir_begin()
	var f := d.get_next()
	while f != "":
		if d.current_is_dir():
			if not f.begins_with("."):
				_scan(dir_path + "/" + f)
		else:
			# in an exported game only "x.png.import" is left; load("x.png") still works through the import
			var file_name := f.trim_suffix(".import").trim_suffix(".remap")
			var base := file_name.get_basename().to_lower()
			if not files.has(base):
				files[base] = []
			var full := dir_path + "/" + file_name
			if not files[base].has(full):
				files[base].append(full)
		f = d.get_next()
	d.list_dir_end()


func path_of(names: Array, exts: Array) -> String:
	for n in names:
		var key := String(n).to_lower()
		for k in files.keys():
			if k == key or k.begins_with(key + "_") or k.begins_with(key + "-"):
				for p in files[k]:
					if String(p).get_extension().to_lower() in exts:
						return p
	return ""


func texture(names: Array) -> Texture2D:
	var p := path_of(names, IMAGE)
	return load(p) as Texture2D if p != "" else null


func model(names: Array) -> Node3D:
	var p := path_of(names, MODEL)
	if p == "":
		return null
	var scene := load(p) as PackedScene
	return scene.instantiate() as Node3D if scene else null


func sound(names: Array) -> AudioStream:
	var p := path_of(names, AUDIO)
	return load(p) as AudioStream if p != "" else null


func play_sfx(names: Array, at: Node = null, volume_db := -4.0) -> void:
	var s := sound(names)
	if s == null:
		return
	var player := AudioStreamPlayer.new()
	player.stream = s
	player.volume_db = volume_db
	player.pitch_scale = randf_range(0.94, 1.06)
	(at if at else self).add_child(player)
	player.finished.connect(player.queue_free)
	player.play()


func play_music(names: Array) -> void:
	var s := sound(names)
	if s:
		_music.stream = s
		_music.play()


## The first AnimationPlayer inside a model (Mixamo and Blender .glb files have one).
func find_animation_player(node: Node) -> AnimationPlayer:
	if node == null:
		return null
	if node is AnimationPlayer:
		return node
	for c in node.get_children():
		var a := find_animation_player(c)
		if a:
			return a
	return null


## An animation whose name contains one of `names` ("run" finds "Armature|Run"), or "".
func pick_animation(anim: AnimationPlayer, names: Array) -> String:
	if anim == null:
		return ""
	var list := anim.get_animation_list()
	for n in names:
		for a in list:
			if String(a).to_lower().contains(String(n).to_lower()):
				return a
	return ""
