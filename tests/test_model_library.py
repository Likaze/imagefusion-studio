import io, json, sys, tempfile, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"engine"))
import model_library as library
import guidance


def fixture(keys):
    header = json.dumps({k:{"shape":[1],"dtype":"U8","data_offsets":[i,i+1]}
                         for i,k in enumerate(keys)}).encode()
    return len(header).to_bytes(8,"little")+header+bytes(len(keys))


class Library(unittest.TestCase):
    def test_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def add(data, confirmed=False):
                library.receive(root,"a.safetensors",io.BytesIO(data),len(data),confirmed)
            for data in (fixture(["lora_up.weight"]),fixture(["double_blocks.0"]),fixture(["custom"])[:-1]):
                with self.assertRaises(ValueError):
                    add(data,True)
            with self.assertRaises(ValueError):
                add(fixture(["unknown"]))
            add(fixture(["unknown"]),True)
            with self.assertRaises(ValueError):
                add(fixture(["different"]),True)
            self.assertEqual((root/"a.safetensors").read_bytes(),fixture(["unknown"]))

    def test_directory(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            extra=base/"extra"
            extra.mkdir()
            (extra/"a.safetensors").write_bytes(fixture(["unknown"]))
            (extra/"b.safetensors").write_bytes(fixture(["control_model.a"]))
            library.connect(base,str(extra))
            self.assertEqual(guidance.catalog(base,"base")["checkpoint"],["a.safetensors"])
            library.connect(base,"")
            self.assertFalse(guidance.catalog(base,"base")["checkpoint"])
            self.assertTrue((extra/"a.safetensors").exists())
