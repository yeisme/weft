class Weft < Formula
  desc "Local-first AI creator inspiration, prototype & sharing workbench (CLI + Studio)"
  homepage "https://github.com/yeisme/weft"
  license "MIT"
  version "0.2.0"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_arm64.tar.gz"
      sha256 "4257b2bacd3fb731cdf976dac796701190e1d0f6d9fa5d3fa01e5db9606e179f"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_darwin_amd64.tar.gz"
      sha256 "92d6597a820ceb4d17d177611b319eb34364b4a8e8b617ffd138f8e8c0f314ec"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_arm64.tar.gz"
      sha256 "c2fafdac5af7d6bfe90998cc290a7ea7f62d86a8af4db4690dc91df8fbd94b32"
    else
      url "https://github.com/yeisme/weft/releases/download/v#{version}/weft_linux_amd64.tar.gz"
      sha256 "5b6f28a96fc57e0f86eedd9315c0e2ee5ec6243f68b2e3bd7ae9934b3d20dd9d"
    end
  end

  def install
    bin.install "weft"
  end

  test do
    assert_match "weft", shell_output("#{bin}/weft version")
  end
end
