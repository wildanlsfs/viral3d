# Bangun, simpan satu berkas program di bin/, lalu buang target/ (ratusan MB).
install:
	cargo build --release
	mkdir -p bin && cp target/release/viral3d bin/viral3d.new && mv bin/viral3d.new bin/viral3d
	cargo clean
test:
	cargo test
.PHONY: install test
